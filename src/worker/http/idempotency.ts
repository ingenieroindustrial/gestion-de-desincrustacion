import { createMiddleware } from "hono/factory";
import { isIdempotencyKey } from "../../shared/field/schemas.ts";
import type { AppEnv } from "../env.ts";
import { ApiError } from "./problem.ts";

/** Respuestas más grandes no se guardan (la cola de campo solo necesita el resultado). */
const MAX_STORED = 32_000;
/** Respuestas que no se repiten: dependen de la sesión o del momento, no de la acción. */
const NOT_STORED = new Set([401, 403, 408, 429]);

interface Stored {
	status: number;
	responseJson: string;
	route: string;
}

/**
 * Mutaciones con `Idempotency-Key` (§8). Si el teléfono reintenta una acción que el
 * servidor ya aplicó, recibe la misma respuesta y nada se repite. Sin la cabecera, la
 * solicitud sigue normal (uso en línea desde el escritorio).
 */
export const idempotent = createMiddleware<AppEnv>(async (c, next) => {
	const key = c.req.header("idempotency-key");
	if (key === undefined) return next();
	if (!isIdempotencyKey(key)) {
		throw new ApiError(
			400,
			"invalid_idempotency_key",
			"Clave de idempotencia inválida",
			"La clave debe tener entre 8 y 100 letras, números, guiones o guiones bajos.",
		);
	}
	const userId = c.get("user").id;
	const route = `${c.req.method} ${c.req.path}`;
	const db = c.env.DB;
	const hit = await db
		.prepare(
			"SELECT status, response_json AS responseJson, route FROM idempotency_keys WHERE user_id = ? AND key = ?",
		)
		.bind(userId, key)
		.first<Stored>();
	if (hit) {
		if (hit.route !== route) {
			throw new ApiError(
				422,
				"idempotency_key_reused",
				"Clave de idempotencia repetida",
				"Esa clave ya se usó para otra acción.",
			);
		}
		const stored = JSON.parse(hit.responseJson) as { contentType: string; body: string };
		return new Response(stored.body, {
			status: hit.status,
			headers: {
				"content-type": stored.contentType,
				"idempotent-replayed": "true",
				"cache-control": "no-store",
			},
		});
	}
	await next();
	const status = c.res.status;
	if (status >= 500 || NOT_STORED.has(status)) return;
	const body = await c.res.clone().text();
	if (body.length > MAX_STORED) return;
	await db
		.prepare(
			`INSERT OR IGNORE INTO idempotency_keys (user_id, key, route, status, response_json, created_at)
			VALUES (?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			userId,
			key,
			route,
			status,
			JSON.stringify({
				contentType: c.res.headers.get("content-type") ?? "application/json",
				body,
			}),
			new Date().toISOString(),
		)
		.run();
});
