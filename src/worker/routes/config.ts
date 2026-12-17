import { Hono } from "hono";
import { uuidv7 } from "../../shared/ids.ts";
import {
	crossCheck,
	kpiTargetSchema,
	SETTINGS,
	SETTINGS_BY_KEY,
	type SettingValue,
	settingValueSchema,
	thresholdSetSchema,
	updateSettingSchema,
} from "../../shared/settings/registry.ts";
import { KPI_DEFINITIONS } from "../../shared/kpi/definitions.ts";
import { audit } from "../audit.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";

/** Configuración (§4.11): parámetros, metas y bandas, todo versionado y de solo inserción. */
const READ = ["admin", "quality"] as const;
const WRITE = ["admin"] as const;

interface SettingRow {
	key: string;
	valueJson: string;
	version: number;
	changedAt: string;
	changedBy: string | null;
}

async function latestSettings(db: D1Database) {
	const { results } = await db
		.prepare(
			`SELECT s.key, s.value_json AS valueJson, s.version, s.changed_at AS changedAt, u.full_name AS changedBy
			FROM settings s LEFT JOIN users u ON u.id = s.changed_by
			WHERE s.version = (SELECT MAX(x.version) FROM settings x WHERE x.key = s.key)`,
		)
		.all<SettingRow>();
	return new Map(results.map((r) => [r.key, r]));
}

function parsed(row: SettingRow | undefined) {
	if (!row) return { value: undefined, isExample: false, source: null as string | null };
	const v = JSON.parse(row.valueJson) as { value?: unknown; isExample?: boolean; source?: string };
	return {
		value: v.value as SettingValue | undefined,
		isExample: Boolean(v.isExample),
		source: v.source ?? null,
	};
}

const forbiddenWrite = () => {
	throw new ApiError(
		403,
		"forbidden",
		"No tiene permiso",
		"Solo el Administrador cambia la configuración.",
	);
};

export const configRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...READ))
	.get("/settings", async (c) => {
		const latest = await latestSettings(c.env.DB);
		return c.json(
			SETTINGS.map((def) => {
				const row = latest.get(def.key);
				const p = parsed(row);
				return {
					key: def.key,
					group: def.group,
					label: def.label,
					help: def.help,
					kind: def.kind,
					value: p.value ?? def.defaultValue,
					isExample: row ? p.isExample : true,
					source: p.source,
					version: row?.version ?? 0,
					changedAt: row?.changedAt ?? null,
					changedBy: row?.changedBy ?? null,
				};
			}),
		);
	})
	.get("/settings/:key/history", async (c) => {
		const key = c.req.param("key");
		if (!SETTINGS_BY_KEY.has(key)) throw new ApiError(404, "not_found", "Parámetro no encontrado");
		const { results } = await c.env.DB.prepare(
			`SELECT s.value_json AS valueJson, s.version, s.changed_at AS changedAt, u.full_name AS changedBy
			FROM settings s LEFT JOIN users u ON u.id = s.changed_by WHERE s.key = ? ORDER BY s.version DESC LIMIT 50`,
		)
			.bind(key)
			.all<Omit<SettingRow, "key">>();
		return c.json(
			results.map((r) => ({
				version: r.version,
				value: (JSON.parse(r.valueJson) as { value?: unknown }).value,
				changedAt: r.changedAt,
				changedBy: r.changedBy,
			})),
		);
	})
	.put("/settings/:key", async (c) => {
		const user = c.get("user");
		if (!user.roles.some((g) => (WRITE as readonly string[]).includes(g.role))) forbiddenWrite();
		const key = c.req.param("key");
		const def = SETTINGS_BY_KEY.get(key);
		if (!def) throw new ApiError(404, "not_found", "Parámetro no encontrado");
		const body = await readJson(c, updateSettingSchema);
		const check = settingValueSchema(def).safeParse(body.value);
		if (!check.success) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				value: check.error.issues.map((i) => i.message),
			});
		}
		const db = c.env.DB;
		const latest = await latestSettings(db);
		const current = latest.get(key);
		if ((current?.version ?? 0) !== body.expectedVersion) {
			throw new ApiError(
				409,
				"version_conflict",
				"Alguien cambió este parámetro",
				"Recargue la página para ver el valor vigente antes de guardar.",
			);
		}
		const conflict = crossCheck(key, check.data, (k) => {
			const row = latest.get(k);
			return parsed(row).value ?? SETTINGS_BY_KEY.get(k)?.defaultValue;
		});
		if (conflict)
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				value: [conflict],
			});
		const version = (current?.version ?? 0) + 1;
		const now = new Date().toISOString();
		// El índice único (key, version) evita dos versiones iguales si dos personas guardan a la vez.
		const result = await db
			.prepare(
				"INSERT OR IGNORE INTO settings (key, value_json, version, changed_by, changed_at) VALUES (?, ?, ?, ?, ?)",
			)
			.bind(key, JSON.stringify({ value: check.data, isExample: false }), version, user.id, now)
			.run();
		if (result.meta.changes === 0) {
			throw new ApiError(
				409,
				"version_conflict",
				"Alguien cambió este parámetro",
				"Recargue la página.",
			);
		}
		await audit(c, {
			action: "settings.updated",
			entity: "setting",
			entityId: key,
			diff: { before: parsed(current).value ?? null, after: check.data, version },
		});
		return c.json({ key, value: check.data, version, changedAt: now, changedBy: user.fullName });
	})
	.get("/kpi-targets", async (c) => {
		const { results } = await c.env.DB.prepare(
			`SELECT kpi_key AS kpiKey, target_x1000 AS target, valid_from AS validFrom, is_example AS isExample
			FROM kpi_targets t WHERE unit_id IS NULL AND valid_from = (
				SELECT MAX(x.valid_from) FROM kpi_targets x WHERE x.kpi_key = t.kpi_key AND x.unit_id IS NULL)`,
		).all<{ kpiKey: string; target: number; validFrom: string; isExample: number }>();
		const byKey = new Map(results.map((r) => [r.kpiKey, r]));
		return c.json(
			KPI_DEFINITIONS.filter((d) => d.unit === "ratio").map((d) => {
				const row = byKey.get(d.key);
				return {
					kpiKey: d.key,
					label: d.label,
					higherIsBetter: d.higherIsBetter,
					target: row ? row.target / 1000 : null,
					validFrom: row?.validFrom ?? null,
					isExample: row ? row.isExample === 1 : false,
				};
			}),
		);
	})
	.put("/kpi-targets", async (c) => {
		const user = c.get("user");
		if (!user.roles.some((g) => (WRITE as readonly string[]).includes(g.role))) forbiddenWrite();
		const body = await readJson(c, kpiTargetSchema);
		if (!KPI_DEFINITIONS.some((d) => d.key === body.kpiKey && d.unit === "ratio"))
			throw new ApiError(404, "not_found", "Indicador no encontrado");
		const now = new Date().toISOString();
		await c.env.DB.prepare(
			"INSERT INTO kpi_targets (id, kpi_key, unit_id, target_x1000, valid_from, is_example) VALUES (?, ?, NULL, ?, ?, 0)",
		)
			.bind(uuidv7(), body.kpiKey, Math.round(body.target * 1000), now)
			.run();
		await audit(c, {
			action: "kpi_target.updated",
			entity: "kpi_target",
			entityId: body.kpiKey,
			diff: { target: body.target },
		});
		return c.json({ kpiKey: body.kpiKey, target: body.target, validFrom: now, isExample: false });
	})
	.get("/thresholds", async (c) => {
		const { results } = await c.env.DB.prepare(
			`SELECT id, luminometer_model AS luminometerModel, surface_category AS surfaceCategory,
			pass_max AS passMax, caution_max AS cautionMax, version, effective_from AS effectiveFrom,
			is_example AS isExample FROM threshold_sets ORDER BY luminometer_model, surface_category, version DESC`,
		).all<{
			id: string;
			luminometerModel: string;
			surfaceCategory: string;
			passMax: number;
			cautionMax: number | null;
			version: number;
			effectiveFrom: string;
			isExample: number;
		}>();
		const { results: models } = await c.env.DB.prepare(
			"SELECT DISTINCT model FROM luminometers WHERE active = 1 ORDER BY model",
		).all<{ model: string }>();
		return c.json({
			sets: results.map((r) => ({ ...r, isExample: r.isExample === 1 })),
			models: models.map((m) => m.model),
		});
	})
	.post("/thresholds", async (c) => {
		const user = c.get("user");
		if (!user.roles.some((g) => (WRITE as readonly string[]).includes(g.role))) forbiddenWrite();
		const body = await readJson(c, thresholdSetSchema);
		const db = c.env.DB;
		const now = new Date().toISOString();
		const row = await db
			.prepare(
				`INSERT INTO threshold_sets (id, luminometer_model, surface_category, pass_max, caution_max, version,
				effective_from, is_example, created_at, updated_at)
				SELECT ?1, ?2, ?3, ?4, ?5, COALESCE(MAX(version), 0) + 1, ?6, 0, ?6, ?6
				FROM threshold_sets WHERE luminometer_model = ?2 AND surface_category = ?3
				RETURNING version`,
			)
			.bind(
				uuidv7(),
				body.luminometerModel,
				body.surfaceCategory,
				body.passMax,
				body.cautionMax,
				now,
			)
			.first<{ version: number }>();
		await audit(c, {
			action: "threshold_set.published",
			entity: "threshold_set",
			entityId: `${body.luminometerModel}|${body.surfaceCategory}`,
			diff: { ...body, version: row?.version },
		});
		return c.json(
			{ ...body, version: row?.version ?? 1, effectiveFrom: now, isExample: false },
			201,
		);
	});
