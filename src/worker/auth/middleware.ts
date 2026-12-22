import { createMiddleware } from "hono/factory";
import type { RoleKey } from "../../../db/schema/people.ts";
import type { AppEnv } from "../env.ts";
import { ApiError } from "../http/problem.ts";
import { getAuthSettings } from "../settings.ts";
import { resolveSession } from "./session.ts";

/** Rutas permitidas mientras el usuario debe cambiar su contraseña temporal. */
const ALLOWED_DURING_PASSWORD_CHANGE = new Set([
	"/api/v1/auth/me",
	"/api/v1/auth/logout",
	"/api/v1/auth/change-password",
]);

/** Exige una sesión válida y deja el usuario en `c.var.user`. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
	const config = await getAuthSettings(c.get("db"));
	const user = await resolveSession(c, {
		sessionHours: config["auth.session_hours"],
		idleMinutes: config["auth.idle_minutes"],
	});
	if (!user) {
		throw new ApiError(
			401,
			"unauthenticated",
			"Sesión requerida",
			"Ingresa de nuevo para continuar.",
		);
	}
	if (user.mustChangePassword && !ALLOWED_DURING_PASSWORD_CHANGE.has(c.req.path)) {
		throw new ApiError(
			403,
			"password_change_required",
			"Debes cambiar tu contraseña",
			"Tu contraseña es temporal. Cámbiala para continuar.",
		);
	}
	c.set("user", user);
	await next();
});

/** Exige al menos uno de los roles indicados (sin importar el alcance). */
export function requireRole(...allowed: RoleKey[]) {
	return createMiddleware<AppEnv>(async (c, next) => {
		const user = c.get("user");
		if (!user.roles.some((grant) => allowed.includes(grant.role))) {
			throw new ApiError(
				403,
				"forbidden",
				"No tienes permiso",
				"Tu rol no permite realizar esta acción.",
			);
		}
		await next();
	});
}

/**
 * Indica si el usuario puede actuar sobre una sede o servicio. Un rol sin
 * alcance cubre todo; con alcance, solo su sede o servicio.
 */
export function canAccessScope(
	grants: AppEnv["Variables"]["user"]["roles"],
	role: RoleKey,
	target: { siteId: string; unitId?: string },
): boolean {
	return grants.some(
		(g) =>
			g.role === role &&
			(g.siteId === null || g.siteId === target.siteId) &&
			(g.unitId === null || g.unitId === target.unitId),
	);
}
