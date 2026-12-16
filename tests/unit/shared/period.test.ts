import { describe, expect, it } from "vite-plus/test";
import {
	addDays,
	dashboardPeriod,
	indicatorSeries,
	mondayOf,
} from "../../../src/shared/kpi/period.ts";

describe("periodos del tablero", () => {
	it("encuentra el lunes de la semana", () => {
		expect(mondayOf("2026-12-16")).toBe("2026-12-14"); // miércoles
		expect(mondayOf("2026-12-14")).toBe("2026-12-14"); // lunes
		expect(mondayOf("2026-12-20")).toBe("2026-12-14"); // domingo
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
	});

	it("arma el periodo actual y el anterior de igual longitud", () => {
		expect(dashboardPeriod("2026-12-16", 3)).toEqual({
			from: "2026-11-30",
			to: "2026-12-16",
			previousFrom: "2026-11-09",
			previousTo: "2026-11-29",
			weeks: ["2026-11-30", "2026-12-07", "2026-12-14"],
		});
		expect(() => dashboardPeriod("2026-12-16", 0)).toThrow(RangeError);
	});

	it("suma valor, periodo anterior y tendencia semanal", () => {
		const period = dashboardPeriod("2026-12-16", 2);
		const series = indicatorSeries(
			[
				{ week: "2026-11-30", numerator: 3, denominator: 4 },
				{ week: "2026-12-07", numerator: 8, denominator: 10 },
				{ week: "2026-12-14", numerator: 0, denominator: 0 },
				{ week: "2026-11-16", numerator: 9, denominator: 9 }, // fuera de ambos periodos
			],
			period,
		);
		expect(series).toEqual({
			value: 0.8,
			previous: 0.75,
			numerator: 8,
			denominator: 10,
			trend: [0.8, null],
		});
		expect(indicatorSeries([], period)).toMatchObject({
			value: null,
			previous: null,
			trend: [null, null],
		});
	});
});
