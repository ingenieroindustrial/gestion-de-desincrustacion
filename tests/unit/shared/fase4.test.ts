import { describe, expect, it } from "vite-plus/test";
import {
	ATP_EXPORT_COLUMNS,
	atpCsv,
	exportFileName,
	type AtpExportRow,
} from "../../../src/shared/export/atp.ts";
import {
	clearDailySql,
	DAILY_METRIC_SQL,
	orderFactsSql,
	rebuildDailySql,
} from "../../../src/shared/kpi/aggregate.ts";
import {
	DAILY_KPIS,
	KPI_BY_KEY,
	KPI_DEFINITIONS,
	kpiValue,
	meetsTarget,
	overdueBucket,
	pareto,
} from "../../../src/shared/kpi/definitions.ts";
import { NOTIFICATION_KIND_KEYS, NOTIFICATION_KINDS } from "../../../src/shared/notifications.ts";
import {
	crossCheck,
	kpiTargetSchema,
	SETTING_GROUPS,
	SETTINGS,
	SETTINGS_BY_KEY,
	settingValueSchema,
	thresholdSetSchema,
	updateSettingSchema,
} from "../../../src/shared/settings/registry.ts";

const def = (key: string) => {
	const d = SETTINGS_BY_KEY.get(key);
	if (!d) throw new Error(key);
	return d;
};

describe("indicadores (§4.7)", () => {
	it("cada indicador diario tiene SQL de numerador y denominador", () => {
		for (const k of DAILY_KPIS) expect(DAILY_METRIC_SQL[k.key]).toBeDefined();
		expect(Object.keys(DAILY_METRIC_SQL).sort()).toEqual(DAILY_KPIS.map((k) => k.key).sort());
		expect(KPI_BY_KEY.get("coverage")?.source).toBe("live");
		expect(new Set(KPI_DEFINITIONS.map((k) => k.key)).size).toBe(KPI_DEFINITIONS.length);
	});

	it("calcula el valor y si cumple la meta según el sentido del indicador", () => {
		expect(kpiValue("ratio", 3, 4)).toBe(0.75);
		expect(kpiValue("ratio", 0, 0)).toBeNull();
		expect(meetsTarget(0.9, 0.85, true)).toBe(true);
		expect(meetsTarget(0.2, 0.15, false)).toBe(false);
		expect(meetsTarget(null, 0.15, false)).toBeNull();
		expect(meetsTarget(0.5, null, true)).toBeNull();
	});

	it("clasifica las vencidas por antigüedad", () => {
		expect(overdueBucket(0)).toBe("lt24h");
		expect(overdueBucket(23.9)).toBe("lt24h");
		expect(overdueBucket(24)).toBe("d1to3");
		expect(overdueBucket(71)).toBe("d1to3");
		expect(overdueBucket(72)).toBe("gt3d");
		expect(overdueBucket(Number.POSITIVE_INFINITY)).toBe("gt3d");
	});

	it("ordena el Pareto y acumula", () => {
		expect(
			pareto([{ count: 1 }, { count: 3 }]).map((r) => [r.count, r.share, r.cumulative]),
		).toEqual([
			[3, 0.75, 0.75],
			[1, 0.25, 1],
		]);
		expect(pareto([{ count: 0 }])[0]).toMatchObject({ share: 0, cumulative: 0 });
	});

	it("arma el SQL de reconstrucción sin UNION (D1 limita los compuestos)", () => {
		const all = rebuildDailySql("all");
		expect(all).not.toContain("UNION");
		expect(all).toContain("json_each");
		expect(all).toContain("w.staged = 0");
		expect(all).toContain("batch_undone");
		expect(rebuildDailySql("claimed")).toContain("k.claim = ?1");
		expect(orderFactsSql("range")).toContain("BETWEEN ?1 AND ?2");
		expect(clearDailySql("all")).toBe("DELETE FROM kpi_daily");
		expect(clearDailySql("claimed")).toContain("k.claim = ?1");
	});
});

describe("parámetros configurables (§4.11)", () => {
	it("todos los parámetros tienen grupo conocido y un valor por defecto válido", () => {
		const groups = new Set(SETTING_GROUPS.map((g) => g.key));
		for (const d of SETTINGS) {
			expect(groups.has(d.group)).toBe(true);
			expect(settingValueSchema(d).safeParse(d.defaultValue).success).toBe(true);
		}
	});

	it("valida enteros, porcentajes, horas, listas y motivos", () => {
		expect(settingValueSchema(def("rework.max_attempts")).safeParse(2.5).success).toBe(false);
		expect(settingValueSchema(def("rework.max_attempts")).safeParse(99).success).toBe(false);
		expect(
			settingValueSchema(def("scheduling.max_batch_write_share")).safeParse(0.95).success,
		).toBe(false);
		expect(
			settingValueSchema(def("notifications.daily_summary_time")).safeParse("25:00").success,
		).toBe(false);
		expect(
			settingValueSchema(def("notifications.daily_summary_time")).safeParse("06:30").success,
		).toBe(true);
		expect(
			settingValueSchema(def("equipment.physical_states")).safeParse(["Bueno", "bueno"]).success,
		).toBe(false);
		expect(settingValueSchema(def("atp.caution_counts_as_pass")).safeParse("sí").success).toBe(
			false,
		);
		const reasons = settingValueSchema(def("issues.reasons"));
		expect(reasons.safeParse([{ code: "Ocupada", label: "Ocupada" }]).success).toBe(false);
		expect(
			reasons.safeParse([
				{ code: "ocupada", label: "Ocupada" },
				{ code: "ocupada", label: "Otra" },
			]).success,
		).toBe(false);
		expect(reasons.safeParse([{ code: "ocupada", label: "Habitación ocupada" }]).success).toBe(
			true,
		);
	});

	it("exige coherencia entre estados funcionales y estados que bloquean", () => {
		const current = (k: string) =>
			k === "equipment.functional_states"
				? ["Funciona", "No funciona"]
				: k === "equipment.blocking_functional_states"
					? ["No funciona"]
					: undefined;
		expect(crossCheck("equipment.blocking_functional_states", ["Otro"], current)).toContain("Otro");
		expect(crossCheck("equipment.blocking_functional_states", ["No funciona"], current)).toBeNull();
		expect(crossCheck("equipment.functional_states", ["Funciona"], current)).toContain(
			"No funciona",
		);
		expect(crossCheck("photos.required", true, current)).toBeNull();
	});

	it("valida metas y bandas", () => {
		expect(updateSettingSchema.safeParse({ value: 1, expectedVersion: -1 }).success).toBe(false);
		expect(kpiTargetSchema.safeParse({ kpiKey: "timeliness", target: 1.2 }).success).toBe(false);
		const band = {
			luminometerModel: "M",
			surfaceCategory: "high_touch",
			passMax: 100,
			cautionMax: 200,
		};
		expect(thresholdSetSchema.safeParse({ ...band, luminometerModel: "Modelo" }).success).toBe(
			true,
		);
		expect(
			thresholdSetSchema.safeParse({ ...band, luminometerModel: "Modelo", cautionMax: 50 }).success,
		).toBe(false);
		expect(
			thresholdSetSchema.safeParse({ ...band, luminometerModel: "Modelo", cautionMax: null })
				.success,
		).toBe(true);
	});
});

describe("exportación de lecturas ATP", () => {
	const row: AtpExportRow = {
		id: "r1",
		measuredAt: "2026-11-02T15:04:00.000Z",
		orderCode: "DES-2026-000001",
		site: "Sede Kennedy",
		unit: "Urgencias",
		assetCode: "HAB-101",
		asset: "Cubículo; 101",
		assetType: "Cubículo",
		checkpoint: "=Grifería",
		surface: "environmental",
		attempt: 1,
		rlu: 1250,
		band: "fail",
		luminometerModel: "Neogen Clean-Trace",
		luminometerSerial: "CT-1",
		swabLot: "L1",
		passMax: 250,
		cautionMax: null,
		thresholdVersion: 1,
	};

	it("arma un CSV para Excel en español, sin fórmulas inyectadas", () => {
		const csv = atpCsv([row]);
		expect(csv.startsWith("\uFEFFFecha y hora;Orden;")).toBe(true);
		const line = csv.split("\r\n")[1] ?? "";
		expect(line).toContain("02/11/2026 10:04");
		expect(line).toContain('"Cubículo; 101"');
		expect(line).toContain("'=Grifería");
		expect(line).toContain("Ambiental");
		expect(line).toContain("No conforme");
		expect(line.split(";").length).toBeGreaterThanOrEqual(ATP_EXPORT_COLUMNS.length);
		expect(exportFileName("lecturas-atp", "2026-11-01", "2026-11-30", "csv")).toBe(
			"lecturas-atp_2026-11-01_2026-11-30.csv",
		);
	});
});

describe("tipos de notificación", () => {
	it("son únicos y tienen etiqueta y destinatarios", () => {
		expect(new Set(NOTIFICATION_KIND_KEYS).size).toBe(NOTIFICATION_KINDS.length);
		for (const k of NOTIFICATION_KINDS) expect(k.label && k.audience).toBeTruthy();
	});
});
