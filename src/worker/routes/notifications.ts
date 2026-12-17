import { Hono } from "hono";
import { z } from "zod";
import { NOTIFICATION_KIND_KEYS, NOTIFICATION_KINDS } from "../../shared/notifications.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { scanNotifications } from "../jobs/notifications.ts";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
/** El barrido también corre al consultar, como mucho cada 5 minutos por instancia (la preview no tiene cron). */
const SCAN_EVERY_MS = 5 * 60_000;
let lastScan = 0;

const PreferenceBody = z.object({
	kind: z.enum(NOTIFICATION_KIND_KEYS),
	enabled: z.boolean(),
});

/** Centro de notificaciones del usuario actual (§4.8). */
export const notificationRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const db = c.env.DB;
		if (Date.now() - lastScan > SCAN_EVERY_MS) {
			lastScan = Date.now();
			c.executionCtx.waitUntil(scanNotifications(db).catch(() => 0));
		}
		const before = c.req.query("before");
		const unreadOnly = c.req.query("unread") === "1";
		const [list, count] = await db.batch([
			db
				.prepare(
					`SELECT id, kind, title, body, link, read_at AS readAt, created_at AS createdAt
					FROM notifications WHERE user_id = ?1 AND (?2 IS NULL OR created_at < ?2)
					AND (?3 = 0 OR read_at IS NULL)
					ORDER BY created_at DESC LIMIT 50`,
				)
				.bind(c.get("user").id, before ?? null, unreadOnly ? 1 : 0),
			db
				.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL")
				.bind(c.get("user").id),
		]);
		const items = (list?.results ?? []) as Array<{ createdAt: string }>;
		return c.json({
			items,
			unread: (count?.results[0] as { n: number } | undefined)?.n ?? 0,
			nextBefore: items.length === 50 ? (items.at(-1)?.createdAt ?? null) : null,
		});
	})
	.post("/:id/read", async (c) => {
		const result = await c.env.DB.prepare(
			`UPDATE notifications SET read_at = ${NOW}, updated_at = ${NOW}
			WHERE id = ? AND user_id = ? AND read_at IS NULL`,
		)
			.bind(c.req.param("id"), c.get("user").id)
			.run();
		return c.json({ updated: result.meta.changes });
	})
	.post("/read-all", async (c) => {
		const result = await c.env.DB.prepare(
			`UPDATE notifications SET read_at = ${NOW}, updated_at = ${NOW} WHERE user_id = ? AND read_at IS NULL`,
		)
			.bind(c.get("user").id)
			.run();
		return c.json({ updated: result.meta.changes });
	})
	.get("/preferences", async (c) => {
		const { results } = await c.env.DB.prepare(
			"SELECT kind, enabled FROM notification_preferences WHERE user_id = ?",
		)
			.bind(c.get("user").id)
			.all<{ kind: string; enabled: number }>();
		const off = new Set(results.filter((r) => r.enabled === 0).map((r) => r.kind));
		return c.json({
			kinds: NOTIFICATION_KINDS.map((k) => ({ ...k, enabled: !off.has(k.key) })),
		});
	})
	.put("/preferences", async (c) => {
		const body = await readJson(c, PreferenceBody);
		if (!NOTIFICATION_KIND_KEYS.includes(body.kind))
			throw new ApiError(422, "invalid_kind", "Tipo de aviso no válido");
		await c.env.DB.prepare(
			`INSERT INTO notification_preferences (user_id, kind, enabled, updated_at) VALUES (?, ?, ?, ${NOW})
			ON CONFLICT (user_id, kind) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`,
		)
			.bind(c.get("user").id, body.kind, body.enabled ? 1 : 0)
			.run();
		return c.json({ kind: body.kind, enabled: body.enabled });
	});
