import type { Context } from "hono";
import { auditLog } from "../../db/schema/index.ts";
import { uuidv7 } from "../shared/ids.ts";
import type { AppEnv } from "./env.ts";

export interface AuditEntry {
	action: string;
	entity: string;
	entityId: string;
	/** Cambios relevantes. Nunca contraseñas, PIN ni tokens. */
	diff?: Record<string, unknown>;
	/** Actor explícito cuando aún no hay sesión (p. ej. ingreso fallido). */
	actorId?: string | null;
}

/** Registra una acción en la bitácora append-only (§4.10). */
export async function audit(c: Context<AppEnv>, entry: AuditEntry): Promise<void> {
	const user = c.get("user") as AppEnv["Variables"]["user"] | undefined;
	await c
		.get("db")
		.insert(auditLog)
		.values({
			id: uuidv7(),
			actorId: entry.actorId === undefined ? (user?.id ?? null) : entry.actorId,
			action: entry.action,
			entity: entry.entity,
			entityId: entry.entityId,
			diffJson: entry.diff ? JSON.stringify(entry.diff) : null,
			ip: c.req.header("cf-connecting-ip") ?? null,
			userAgent: c.req.header("user-agent")?.slice(0, 300) ?? null,
			requestId: c.get("requestId"),
			at: new Date().toISOString(),
		});
}
