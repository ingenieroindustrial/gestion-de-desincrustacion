import { and, eq, ne } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { roles, sessions, userRoles, users } from "../../../db/schema/index.ts";
import type { AppEnv, CurrentUser, Database } from "../env.ts";
import { toBase64Url } from "../security/password.ts";

/**
 * Cookie de sesión: `__Host-` obliga a Secure, Path=/ y sin Domain. HttpOnly la
 * oculta de JavaScript y SameSite=Strict evita que otro sitio la envíe.
 */
export const SESSION_COOKIE = "__Host-sesion";
/** Solo se actualiza `last_seen_at` cada 5 minutos para cuidar las escrituras de D1. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

async function sha256(value: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
	return toBase64Url(new Uint8Array(digest));
}

export interface SessionLimits {
	sessionHours: number;
	idleMinutes: number;
}

/** Crea la sesión, guarda solo el hash del token y envía la cookie. */
export async function startSession(
	c: Context<AppEnv>,
	userId: string,
	limits: SessionLimits,
): Promise<string> {
	const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
	const id = await sha256(token);
	const now = new Date();
	const expiresAt = new Date(now.getTime() + limits.sessionHours * 3_600_000);
	await c
		.get("db")
		.insert(sessions)
		.values({
			id,
			userId,
			createdAt: now.toISOString(),
			expiresAt: expiresAt.toISOString(),
			lastSeenAt: now.toISOString(),
			ip: c.req.header("cf-connecting-ip") ?? null,
			userAgent: c.req.header("user-agent")?.slice(0, 300) ?? null,
		});
	setCookie(c, SESSION_COOKIE, token, {
		httpOnly: true,
		secure: true,
		sameSite: "Strict",
		path: "/",
		expires: expiresAt,
	});
	return id;
}

export function clearSessionCookie(c: Context<AppEnv>) {
	deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
}

export async function loadRoles(db: Database, userId: string) {
	const rows = await db
		.select({ role: roles.key, siteId: userRoles.scopeSiteId, unitId: userRoles.scopeUnitId })
		.from(userRoles)
		.innerJoin(roles, eq(roles.id, userRoles.roleId))
		.where(eq(userRoles.userId, userId))
		.all();
	return rows;
}

/**
 * Resuelve el usuario de la cookie. Devuelve null si no hay sesión, si venció
 * por tiempo total o por inactividad, o si el usuario está inactivo.
 */
export async function resolveSession(
	c: Context<AppEnv>,
	limits: SessionLimits,
): Promise<CurrentUser | null> {
	const token = getCookie(c, SESSION_COOKIE);
	if (!token || token.length > 100) return null;
	const db = c.get("db");
	const id = await sha256(token);
	const row = await db
		.select({
			session: sessions,
			user: {
				id: users.id,
				username: users.username,
				fullName: users.fullName,
				mustChangePassword: users.mustChangePassword,
				active: users.active,
			},
		})
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.userId))
		.where(eq(sessions.id, id))
		.get();
	if (!row) return null;

	const now = Date.now();
	const lastSeen = Date.parse(row.session.lastSeenAt);
	const expired =
		Date.parse(row.session.expiresAt) <= now || now - lastSeen > limits.idleMinutes * 60_000;
	if (expired || !row.user.active) {
		await db.delete(sessions).where(eq(sessions.id, id));
		return null;
	}
	if (now - lastSeen > TOUCH_INTERVAL_MS) {
		await db
			.update(sessions)
			.set({ lastSeenAt: new Date(now).toISOString() })
			.where(eq(sessions.id, id));
	}
	return {
		id: row.user.id,
		username: row.user.username,
		fullName: row.user.fullName,
		mustChangePassword: row.user.mustChangePassword,
		roles: await loadRoles(db, row.user.id),
		sessionId: id,
	};
}

/** Cierra todas las sesiones de un usuario, salvo opcionalmente la actual. */
export async function revokeSessions(db: Database, userId: string, exceptSessionId?: string) {
	await db
		.delete(sessions)
		.where(
			exceptSessionId
				? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId))
				: eq(sessions.userId, userId),
		);
}
