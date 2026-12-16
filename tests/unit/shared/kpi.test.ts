import { describe, expect, it } from "vite-plus/test";
import { delta, mean, median, p90, percentile, ratio } from "../../../src/shared/kpi/stats.ts";
import { pChart } from "../../../src/shared/kpi/p-chart.ts";

describe("estadística de indicadores", () => {
	it("mediana y P90 con interpolación lineal (como PERCENTIL.INC)", () => {
		const v = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
		expect(median(v)).toBe(55);
		expect(p90(v)).toBe(91);
		expect(percentile([5], 0.9)).toBe(5);
	});
	it("es robusta a lecturas extremas (distribución sesgada)", () => {
		const v = [12, 15, 18, 22, 25, 30, 45000];
		expect(median(v)).toBe(22);
		expect(mean(v)).toBeGreaterThan(6000);
	});
	it("ignora valores no finitos y devuelve null sin datos", () => {
		expect(median([])).toBeNull();
		expect(mean([])).toBeNull();
		expect(median([Number.NaN, 4])).toBe(4);
	});
	it("valida el rango del percentil", () => {
		expect(() => percentile([1], 1.5)).toThrow(RangeError);
		expect(() => percentile([1], -0.1)).toThrow(RangeError);
	});
	it("razón y variación seguras", () => {
		expect(ratio(3, 4)).toBe(0.75);
		expect(ratio(3, 0)).toBeNull();
		expect(delta(0.8, 0.75)).toBeCloseTo(0.05);
		expect(delta(null, 0.75)).toBeNull();
		expect(delta(0.8, null)).toBeNull();
	});
});

describe("gráfico de control p", () => {
	it("calcula la línea central ponderada y límites por tamaño de subgrupo", () => {
		const r = pChart([
			{ label: "S1", conforming: 80, total: 100 },
			{ label: "S2", conforming: 90, total: 100 },
			{ label: "S3", conforming: 20, total: 25 },
		]);
		expect(r.centerLine).toBeCloseTo(190 / 225);
		const [s1, , s3] = r.points;
		expect(s1?.ucl).toBeCloseTo(0.8444 + 3 * Math.sqrt((0.8444 * 0.1556) / 100), 3);
		expect((s3?.ucl ?? 0) - (s3?.lcl ?? 0)).toBeGreaterThan((s1?.ucl ?? 0) - (s1?.lcl ?? 0));
	});
	it("detecta puntos fuera de control y acota los límites a [0, 1]", () => {
		const r = pChart([
			{ label: "S1", conforming: 95, total: 100 },
			{ label: "S2", conforming: 96, total: 100 },
			{ label: "S3", conforming: 60, total: 100 },
		]);
		expect(r.points[2]?.outOfControl).toBe(true);
		for (const p of r.points) {
			expect(p.ucl ?? 0).toBeLessThanOrEqual(1);
			expect(p.lcl ?? 0).toBeGreaterThanOrEqual(0);
		}
	});
	it("maneja subgrupos vacíos y periodos sin datos", () => {
		expect(pChart([]).centerLine).toBeNull();
		const r = pChart([
			{ label: "S1", conforming: 0, total: 0 },
			{ label: "S2", conforming: 5, total: 10 },
		]);
		expect(r.points[0]).toMatchObject({ p: null, ucl: null, outOfControl: false });
	});
	it("rechaza subgrupos imposibles", () => {
		expect(() => pChart([{ label: "S1", conforming: 11, total: 10 }])).toThrow(RangeError);
	});
});
