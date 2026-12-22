import { and, eq, ne } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { roles, sessions, userRoles, users } from "../../../db/schema/index.ts";
import { ROLE_KEYS } from "../../../db/schema/people.ts";
import type { AppEnv, CurrentUser, Database } from "../env.ts";
import { toBase64Url } from "../security/password.ts";

/**
 * Cookie de sesión: `__Host-` obliga a Secure, Path=/ y sin Domain. HttpOnly la
 * oculta de JavaScript y SameSite=Strict evita que otro sitio la envíe.
 */
export const SESSION_COOKIE = "__Host-sesion";

/**
 * En `cf dev` la app corre en http://localhost, donde Safari (WebKit) descarta las cookies
 * `Secure` y por tanto las `__Host-`. Solo ahí la cookie va sin prefijo ni `Secure`, para
 * poder probar el flujo de campo en WebKit; staging, previews y producción no cambian.
 */
function cookieFor(c: Context<AppEnv>) {
	const local = c.env.APP_ENV === "development";
	return { name: local ? "sesion" : SESSION_COOKIE, secure: !local };
}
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
	const cookie = cookieFor(c);
	setCookie(c, cookie.name, token, {
		httpOnly: true,
		secure: cookie.secure,
		sameSite: "Strict",
		path: "/",
		expires: expiresAt,
	});
	return id;
}

export function clearSessionCookie(c: Context<AppEnv>) {
	const cookie = cookieFor(c);
	deleteCookie(c, cookie.name, { path: "/", secure: cookie.secure });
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

type Grant = Awaited<ReturnType<typeof loadRoles>>[number];

/**
 * Roles con los que actúa el usuario (ADR 0026): el Administrador puede hacer
 * lo de todos los roles, con el mismo alcance de su rol de Administrador.
 * Las pantallas de Usuarios siguen mostrando y editando los roles asignados.
 */
export function effectiveRoles(grants: Grant[]): Grant[] {
	const admins = grants.filter((g) => g.role === "admin");
	if (admins.length === 0) return grants;
	const out = [...grants];
	for (const role of ROLE_KEYS) {
		if (role === "admin") continue;
		for (const a of admins) {
			if (!out.some((g) => g.role === role && g.siteId === a.siteId && g.unitId === a.unitId))
				out.push({ role, siteId: a.siteId, unitId: a.unitId });
		}
	}
	return out;
}

/**
 * Resuelve el usuario de la cookie. Devuelve null si no hay sesión, si venció
 * por tiempo total o por inactividad, o si el usuario está inactivo.
 */
export async function resolveSession(
	c: Context<AppEnv>,
	limits: SessionLimits,
): Promise<CurrentUser | null> {
	const token = getCookie(c, cookieFor(c).name);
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
		roles: effectiveRoles(await loadRoles(db, row.user.id)),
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
