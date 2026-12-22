import { asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { roles, userRoles, users } from "../../../db/schema/index.ts";
import { ROLE_KEYS } from "../../../db/schema/people.ts";
import {
	checkPassword,
	generatePassword,
	generateUsername,
	PASSWORD_PROBLEM_MESSAGES,
	USERNAME_PATTERN,
} from "../../shared/auth/credentials.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { audit } from "../audit.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import { loadRoles, revokeSessions } from "../auth/session.ts";
import type { AppEnv, Database } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { configuredIterations, hashSecret } from "../security/password.ts";
import { getAuthSettings } from "../settings.ts";

const Username = z
	.string()
	.trim()
	.toLowerCase()
	.min(3, "El usuario debe tener al menos 3 caracteres.")
	.max(64, "El usuario no puede superar 64 caracteres.")
	.regex(USERNAME_PATTERN, "Usa minúsculas, números y . _ - (p. ej. laura.gomez).");

const RoleGrantInput = z.object({
	role: z.enum(ROLE_KEYS, { message: "Rol desconocido." }),
	siteId: z.string().min(1).nullable().optional(),
	unitId: z.string().min(1).nullable().optional(),
});
const RolesInput = z.array(RoleGrantInput).min(1, "Asigna al menos un rol.").max(20);

const CreateUserBody = z.object({
	fullName: z.string().trim().min(3, "Ingresa el nombre completo.").max(120),
	username: Username.optional(),
	jobTitle: z.string().trim().max(120).optional(),
	email: z.email("Correo no válido.").optional(),
	roles: RolesInput,
	/** La escribe o genera el Administrador; si se omite, la genera el servidor. */
	password: z.string().max(128).optional(),
	/** Si se omite, se usa `auth.force_password_change`. */
	mustChangePassword: z.boolean().optional(),
});

const UpdateUserBody = z
	.object({
		fullName: z.string().trim().min(3, "Ingresa el nombre completo.").max(120),
		username: Username,
		jobTitle: z.string().trim().max(120).nullable(),
		email: z.email("Correo no válido.").nullable(),
		active: z.boolean(),
		mustChangePassword: z.boolean(),
	})
	.partial();

const ResetPasswordBody = z.object({
	password: z.string().max(128).optional(),
	mustChangePassword: z.boolean().optional(),
});

const publicUser = {
	id: users.id,
	username: users.username,
	fullName: users.fullName,
	jobTitle: users.jobTitle,
	email: users.email,
	active: users.active,
	mustChangePassword: users.mustChangePassword,
	lockedUntil: users.lockedUntil,
	lastLoginAt: users.lastLoginAt,
	createdAt: users.createdAt,
};

async function takenUsernames(db: Database): Promise<Set<string>> {
	const rows = await db.select({ username: users.username }).from(users).all();
	return new Set(rows.map((r) => r.username));
}

async function resolvePassword(db: Database, username: string, requested: string | undefined) {
	if (requested === undefined) return generatePassword();
	const config = await getAuthSettings(db);
	const problems = checkPassword(requested, username, {
		minLength: config["auth.password_min_length"],
	});
	if (problems.length > 0) {
		throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
			password: problems.map((p) => PASSWORD_PROBLEM_MESSAGES[p]),
		});
	}
	return requested;
}

async function replaceRoles(db: Database, userId: string, grants: z.infer<typeof RolesInput>) {
	const roleRows = await db.select({ id: roles.id, key: roles.key }).from(roles).all();
	const idByKey = new Map(roleRows.map((r) => [r.key, r.id]));
	await db.batch([
		db.delete(userRoles).where(eq(userRoles.userId, userId)),
		...grants.map((g) =>
			db.insert(userRoles).values({
				id: uuidv7(),
				userId,
				roleId: idByKey.get(g.role) ?? `role-${g.role}`,
				scopeSiteId: g.siteId ?? null,
				scopeUnitId: g.unitId ?? null,
			}),
		),
	]);
}

function usernameTaken(): never {
	throw new ApiError(409, "username_taken", "El usuario ya existe", undefined, {
		username: ["Ese nombre de usuario ya está en uso."],
	});
}

async function findUser(db: Database, id: string) {
	const user = await db.select(publicUser).from(users).where(eq(users.id, id)).get();
	if (!user) throw new ApiError(404, "not_found", "Usuario no encontrado");
	return user;
}

/** Administración de usuarios: solo el rol Administrador (ADR 0002). */
export const adminUserRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole("admin"))
	.get("/", async (c) => {
		const db = c.get("db");
		const list = await db.select(publicUser).from(users).orderBy(asc(users.fullName)).all();
		const grants = await db
			.select({
				userId: userRoles.userId,
				role: roles.key,
				siteId: userRoles.scopeSiteId,
				unitId: userRoles.scopeUnitId,
			})
			.from(userRoles)
			.innerJoin(roles, eq(roles.id, userRoles.roleId))
			.all();
		return c.json(
			list.map((u) => ({
				...u,
				roles: grants.filter((g) => g.userId === u.id).map(({ userId: _u, ...g }) => g),
			})),
		);
	})
	.post("/", async (c) => {
		const body = await readJson(c, CreateUserBody);
		const db = c.get("db");
		const taken = await takenUsernames(db);
		const username = body.username ?? generateUsername(body.fullName, taken);
		if (taken.has(username)) usernameTaken();
		const password = await resolvePassword(db, username, body.password);
		const config = await getAuthSettings(db);
		const id = uuidv7();
		await db.insert(users).values({
			id,
			username,
			fullName: body.fullName,
			jobTitle: body.jobTitle ?? null,
			email: body.email ?? null,
			passwordHash: await hashSecret(password, configuredIterations(c.env)),
			mustChangePassword: body.mustChangePassword ?? config["auth.force_password_change"],
			createdBy: c.get("user").id,
		});
		await replaceRoles(db, id, body.roles);
		await audit(c, {
			action: "user.created",
			entity: "user",
			entityId: id,
			// Nunca la contraseña: solo si la generó el sistema y si se pidió cambiarla.
			diff: {
				username,
				fullName: body.fullName,
				roles: body.roles,
				passwordGenerated: body.password === undefined,
				mustChangePassword: body.mustChangePassword ?? config["auth.force_password_change"],
			},
		});
		return c.json(
			{
				user: { ...(await findUser(db, id)), roles: await loadRoles(db, id) },
				// El Administrador la ve solo en esta respuesta: se guarda como hash, no se puede consultar después (ADR 0016).
				password,
			},
			201,
		);
	})
	.patch("/:id", async (c) => {
		const body = await readJson(c, UpdateUserBody);
		const db = c.get("db");
		const id = c.req.param("id");
		const before = await findUser(db, id);
		if (id === c.get("user").id && body.active === false) {
			throw new ApiError(409, "cannot_deactivate_self", "No puedes desactivar tu propia cuenta");
		}
		if (body.username && body.username !== before.username) {
			const taken = await takenUsernames(db);
			if (taken.has(body.username)) usernameTaken();
		}
		await db
			.update(users)
			.set({ ...body, updatedAt: sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))` })
			.where(eq(users.id, id));
		if (body.active === false) await revokeSessions(db, id);
		const diff = Object.fromEntries(
			Object.entries(body).map(([k, v]) => [k, { from: before[k as keyof typeof before], to: v }]),
		);
		await audit(c, { action: "user.updated", entity: "user", entityId: id, diff });
		return c.json({ ...(await findUser(db, id)), roles: await loadRoles(db, id) });
	})
	.put("/:id/roles", async (c) => {
		const body = await readJson(c, z.object({ roles: RolesInput }));
		const db = c.get("db");
		const id = c.req.param("id");
		await findUser(db, id);
		if (id === c.get("user").id && !body.roles.some((g) => g.role === "admin")) {
			throw new ApiError(
				409,
				"cannot_remove_own_admin",
				"No puedes quitarte tu propio rol de Administrador",
				"Pide a otro administrador que lo haga, para que la aplicación nunca quede sin administrador.",
			);
		}
		const before = await loadRoles(db, id);
		await replaceRoles(db, id, body.roles);
		await audit(c, {
			action: "user.roles_changed",
			entity: "user",
			entityId: id,
			diff: { from: before, to: body.roles },
		});
		return c.json(await loadRoles(db, id));
	})
	.post("/:id/password", async (c) => {
		const body = await readJson(c, ResetPasswordBody);
		const db = c.get("db");
		const id = c.req.param("id");
		const user = await findUser(db, id);
		const password = await resolvePassword(db, user.username, body.password);
		const config = await getAuthSettings(db);
		await db
			.update(users)
			.set({
				passwordHash: await hashSecret(password, configuredIterations(c.env)),
				mustChangePassword: body.mustChangePassword ?? config["auth.force_password_change"],
				passwordChangedAt: new Date().toISOString(),
				failedLogins: 0,
				lockedUntil: null,
			})
			.where(eq(users.id, id));
		await revokeSessions(db, id);
		const mustChangePassword = body.mustChangePassword ?? config["auth.force_password_change"];
		await audit(c, {
			action: "user.password_reset",
			entity: "user",
			entityId: id,
			diff: { passwordGenerated: body.password === undefined, mustChangePassword },
		});
		return c.json({ password, mustChangePassword });
	})
	.post("/:id/unlock", async (c) => {
		const db = c.get("db");
		const id = c.req.param("id");
		await findUser(db, id);
		await db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, id));
		await audit(c, { action: "user.unlocked", entity: "user", entityId: id });
		return c.body(null, 204);
	});
