import type { RoleKey } from "../../../db/schema/people.ts";
import { CYCLE_CANCEL_ROLES } from "../../shared/scheduling/cycle.ts";
import type { CurrentUser } from "../env.ts";
import { sitesInScope } from "../routes/catalog.ts";
import { ApiError } from "./problem.ts";

/** Quién programa, marca y llena rondas; quién consulta órdenes; y quién ve informes (ADR 0028). */
export const OPERATE: RoleKey[] = ["coordinator", "biomedical", "admin"];
/** Quién anula un ciclo (ADR 0047). */
export const CANCEL_CYCLE: RoleKey[] = [...CYCLE_CANCEL_ROLES];
export const READ_ORDERS: RoleKey[] = [...OPERATE, "quality"];
export const READ_REPORTS: RoleKey[] = [...READ_ORDERS, "management"];

export function forbidden(detail = "Tu rol no permite realizar esta acción."): never {
	throw new ApiError(403, "forbidden", "No tienes permiso", detail);
}

export function invalid(field: string, message: string): never {
	throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
		[field]: [message],
	});
}

export function requireAny(user: CurrentUser, roles: RoleKey[]): void {
	if (!user.roles.some((g) => roles.includes(g.role))) forbidden();
}

/** Sede dentro del alcance del usuario para esos roles. */
export async function ensureScope(
	db: D1Database,
	user: CurrentUser,
	roles: RoleKey[],
	siteId: string,
): Promise<void> {
	const scope = await sitesInScope(db, user, roles);
	if (scope !== null && !scope.has(siteId)) forbidden("Está en una sede fuera de tu alcance.");
}
