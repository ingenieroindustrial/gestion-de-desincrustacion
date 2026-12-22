import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { sessions, users } from "../../../db/schema/index.ts";
import { checkPassword, PASSWORD_PROBLEM_MESSAGES } from "../../shared/auth/credentials.ts";
import { setPinSchema } from "../../shared/handover/schemas.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import {
	clearSessionCookie,
	effectiveRoles,
	loadRoles,
	revokeSessions,
	startSession,
} from "../auth/session.ts";
import type { AppEnv } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import {
	configuredIterations,
	hashSecret,
	needsRehash,
	verifySecret,
} from "../security/password.ts";
import { getAuthSettings } from "../settings.ts";

const LoginBody = z.object({
	username: z.string().trim().toLowerCase().min(1, "Ingrese su usuario.").max(64),
	password: z.string().min(1, "Ingrese su contraseña.").max(128),
});

const ChangePasswordBody = z.object({
	currentPassword: z.string().min(1, "Ingrese su contraseña actual.").max(128),
	newPassword: z.string().min(1, "Ingrese la contraseña nueva.").max(128),
});

/**
 * Hash fijo para verificar aunque el usuario no exista: así el tiempo de
 * respuesta no revela qué usuarios existen.
 */
let dummyHash: Promise<string> | undefined;

const INVALID_CREDENTIALS = new ApiError(
	401,
	"invalid_credentials",
	"Usuario o contraseña incorrectos",
	"Revise los datos e intente de nuevo.",
);

export const authRoutes = new Hono<AppEnv>()
	.post("/login", async (c) => {
		// Límite por IP antes de verificar nada: frena a quien prueba muchas cuentas distintas.
		// El bloqueo por cuenta (más abajo) sigue frenando a quien insiste con una sola.
		const ip = c.req.header("cf-connecting-ip");
		// En `cf dev` (desarrollo y E2E) todas las pruebas ingresan desde la misma IP:
		// el límite por IP solo aplica en test, previews, staging y producción.
		if (ip && c.env.APP_ENV !== "development") {
			const { success } = await c.env.LOGIN_LIMITER.limit({ key: `login:${ip}` });
			if (!success)
				throw new ApiError(
					429,
					"too_many_login_attempts",
					"Demasiados intentos de ingreso",
					"Desde este equipo se intentó ingresar muchas veces seguidas. Espere un minuto e intente de nuevo.",
				);
		}
		const { username, password } = await readJson(c, LoginBody);
		const db = c.get("db");
		const config = await getAuthSettings(db);
		const user = await db.select().from(users).where(eq(users.username, username)).get();
		const now = new Date();

		if (user?.lockedUntil && Date.parse(user.lockedUntil) > now.getTime()) {
			await audit(c, {
				action: "auth.login_locked",
				entity: "user",
				entityId: user.id,
				actorId: user.id,
			});
			throw new ApiError(
				423,
				"account_locked",
				"Cuenta bloqueada temporalmente",
				"Hubo demasiados intentos fallidos. Espere unos minutos o pida al administrador que la desbloquee.",
			);
		}

		dummyHash ??= hashSecret("contraseña-inexistente", configuredIterations(c.env));
		const valid = await verifySecret(password, user?.passwordHash ?? (await dummyHash));

		if (!user || !user.passwordHash || !valid || !user.active) {
			if (user) {
				const failures = user.failedLogins + 1;
				const lock = failures >= config["auth.max_failed_logins"];
				await db
					.update(users)
					.set({
						failedLogins: lock ? 0 : failures,
						lockedUntil: lock
							? new Date(now.getTime() + config["auth.lockout_minutes"] * 60_000).toISOString()
							: user.lockedUntil,
					})
					.where(eq(users.id, user.id));
				await audit(c, {
					action: lock ? "auth.account_locked" : "auth.login_failed",
					entity: "user",
					entityId: user.id,
					actorId: user.id,
				});
			}
			throw INVALID_CREDENTIALS;
		}

		const iterations = configuredIterations(c.env);
		const rehash = needsRehash(user.passwordHash, iterations);
		await db
			.update(users)
			.set({
				failedLogins: 0,
				lockedUntil: null,
				lastLoginAt: now.toISOString(),
				...(rehash ? { passwordHash: await hashSecret(password, iterations) } : {}),
			})
			.where(eq(users.id, user.id));
		await startSession(c, user.id, {
			sessionHours: config["auth.session_hours"],
			idleMinutes: config["auth.idle_minutes"],
		});
		await audit(c, { action: "auth.login", entity: "user", entityId: user.id, actorId: user.id });

		return c.json({
			user: { id: user.id, username: user.username, fullName: user.fullName },
			roles: effectiveRoles(await loadRoles(db, user.id)),
			mustChangePassword: user.mustChangePassword,
		});
	})
	.post("/logout", requireAuth, async (c) => {
		const user = c.get("user");
		await c.get("db").delete(sessions).where(eq(sessions.id, user.sessionId));
		clearSessionCookie(c);
		await audit(c, { action: "auth.logout", entity: "user", entityId: user.id });
		return c.body(null, 204);
	})
	.get("/me", requireAuth, (c) => {
		const { sessionId: _sessionId, ...user } = c.get("user");
		return c.json(user);
	})
	.post("/change-password", requireAuth, async (c) => {
		const body = await readJson(c, ChangePasswordBody);
		const current = c.get("user");
		const db = c.get("db");
		const config = await getAuthSettings(db);
		const row = await db
			.select({ passwordHash: users.passwordHash })
			.from(users)
			.where(eq(users.id, current.id))
			.get();
		if (!row?.passwordHash || !(await verifySecret(body.currentPassword, row.passwordHash))) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				currentPassword: ["La contraseña actual no es correcta."],
			});
		}
		const messages = checkPassword(body.newPassword, current.username, {
			minLength: config["auth.password_min_length"],
		}).map((p) => PASSWORD_PROBLEM_MESSAGES[p]);
		if (body.newPassword === body.currentPassword) {
			messages.push("La contraseña nueva debe ser distinta de la actual.");
		}
		if (messages.length > 0) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				newPassword: messages,
			});
		}
		await db
			.update(users)
			.set({
				passwordHash: await hashSecret(body.newPassword, configuredIterations(c.env)),
				mustChangePassword: false,
				passwordChangedAt: new Date().toISOString(),
				updatedAt: sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
			})
			.where(eq(users.id, current.id));
		// Cierra las demás sesiones: si alguien más tenía la contraseña, queda fuera.
		await revokeSessions(db, current.id, current.sessionId);
		await audit(c, { action: "auth.password_changed", entity: "user", entityId: current.id });
		return c.body(null, 204);
	})
	// PIN personal para recibir entregas (ADR 0023). Se confirma con la contraseña.
	.get("/pin", requireAuth, async (c) => {
		const row = await c
			.get("db")
			.select({ pinHash: users.pinHash, pinLockedUntil: users.pinLockedUntil })
			.from(users)
			.where(eq(users.id, c.get("user").id))
			.get();
		const locked = row?.pinLockedUntil && Date.parse(row.pinLockedUntil) > Date.now();
		return c.json({
			hasPin: Boolean(row?.pinHash),
			lockedUntil: locked ? row?.pinLockedUntil : null,
		});
	})
	.put("/pin", requireAuth, async (c) => {
		const body = await readJson(c, setPinSchema);
		const current = c.get("user");
		const db = c.get("db");
		const row = await db
			.select({ passwordHash: users.passwordHash })
			.from(users)
			.where(eq(users.id, current.id))
			.get();
		if (!row?.passwordHash || !(await verifySecret(body.currentPassword, row.passwordHash))) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				currentPassword: ["La contraseña actual no es correcta."],
			});
		}
		await db
			.update(users)
			.set({
				pinHash: await hashSecret(body.pin, configuredIterations(c.env)),
				pinFailedAttempts: 0,
				pinLockedUntil: null,
				updatedAt: sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
			})
			.where(eq(users.id, current.id));
		await audit(c, { action: "auth.pin_changed", entity: "user", entityId: current.id });
		return c.body(null, 204);
	});
