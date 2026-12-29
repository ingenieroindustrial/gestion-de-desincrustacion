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
} from "../../../src/shared/kpi/definitions.ts";
import { NOTIFICATION_KIND_KEYS, NOTIFICATION_KINDS } from "../../../src/shared/notifications.ts";
import {
	kpiTargetSchema,
	SETTING_GROUPS,
	SETTINGS,
	SETTINGS_BY_KEY,
	settingValueSchema,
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

	it("clasifica las vencidas por días de calendario", () => {
		expect([1, 3, 4, 7, 8, Number.POSITIVE_INFINITY].map(overdueBucket)).toEqual([
			"d1to3",
			"d1to3",
			"d4to7",
			"d4to7",
			"gt7d",
			"gt7d",
		]);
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

	it("valida enteros, porcentajes, horas y sí o no", () => {
		const ok = (key: string, value: unknown) =>
			settingValueSchema(def(key)).safeParse(value).success;
		expect(ok("alerts.signature_pending_hours", 2.5)).toBe(false);
		expect(ok("alerts.signature_pending_hours", 9999)).toBe(false);
		expect(ok("scheduling.max_batch_write_share", 0.95)).toBe(false);
		expect(ok("notifications.daily_summary_time", "25:00")).toBe(false);
		expect(ok("notifications.daily_summary_time", "06:30")).toBe(true);
		expect(ok("auth.force_password_change", "sí")).toBe(false);
	});

	it("el límite de luminometría empieza sin definir y admite volver a vaciarlo", () => {
		const limit = settingValueSchema(def("round.rlu_limit"));
		expect(def("round.rlu_limit").defaultValue).toBeNull();
		expect(limit.safeParse(null).success).toBe(true);
		expect(limit.safeParse(100).success).toBe(true);
		expect(limit.safeParse(0).success).toBe(false);
	});

	it("valida metas y versiones", () => {
		expect(updateSettingSchema.safeParse({ value: 1, expectedVersion: -1 }).success).toBe(false);
		expect(kpiTargetSchema.safeParse({ kpiKey: "timeliness", target: 1.2 }).success).toBe(false);
		expect(kpiTargetSchema.safeParse({ kpiKey: "timeliness", target: 0.9 }).success).toBe(true);
	});
});

describe("exportación de lecturas ATP", () => {
	const row: AtpExportRow = {
		id: "r1",
		roundDate: "2026-11-02",
		orderCode: "DES-2026-000001",
		site: "Sede Kennedy",
		unit: "Urgencias",
		assetCode: "HAB-101",
		asset: "Cubículo; 101",
		surface: "=Grifería",
		rlu: 1250,
		meets: 0,
		retestRlu: 90,
		retestMeets: 1,
		thirdRlu: null,
		thirdMeets: null,
		notes: null,
	};

	it("arma un CSV para Excel en español, sin fórmulas inyectadas", () => {
		const csv = atpCsv([row, { ...row, retestRlu: null, retestMeets: null }]);
		expect(csv.startsWith("\uFEFFFecha;Orden;")).toBe(true);
		const [, line = "", single = ""] = csv.split("\r\n");
		expect(line).toContain("02/11/2026");
		expect(line).toContain('"Cubículo; 101"');
		expect(line).toContain("'=Grifería;1250;No cumple;90;;Cumple;");
		expect(single).toContain("1250;No cumple;;;No cumple;");
		const third = atpCsv([{ ...row, retestMeets: 0, thirdRlu: 30, thirdMeets: 1 }]);
		expect(third).toContain("1250;No cumple;90;30;Cumple;");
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
