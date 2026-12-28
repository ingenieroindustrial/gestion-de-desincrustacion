import { describe, expect, it } from "vite-plus/test";
import {
	type CycleCalendarInput,
	cycleCalendar,
	monthsBetween,
	weeksBetween,
} from "../../../src/shared/index.ts";

/** Dos semanas: lunes 4 a viernes 15 de enero de 2027, con el lunes 11 festivo. Nueve días hábiles. */
const calendar = (
	over: Partial<CycleCalendarInput> = {},
	byDay: Record<string, [n: number, inCycle: number]> = {},
) =>
	cycleCalendar({
		cycle: { startsOn: "2027-01-04", endsOn: "2027-01-15" },
		total: 36,
		done: 0,
		goal: 5,
		today: "2027-01-06",
		holidays: new Set(["2027-01-11"]),
		doneByDay: new Map(Object.entries(byDay).map(([d, [n, inCycle]]) => [d, { n, inCycle }])),
		...over,
	});

describe("calendario del ciclo (ADR 0049)", () => {
	const byDay: Record<string, [number, number]> = {
		"2027-01-04": [6, 5],
		"2027-01-05": [2, 2],
		"2027-01-06": [1, 1],
	};

	it("da un estado a cada día: meta, por debajo, hoy, no hábil, previsto y fuera", () => {
		const c = calendar({ done: 8 }, byDay);
		const status = (d: string) => c.day(d).status;
		expect(status("2027-01-03")).toBe("out");
		expect(c.day("2027-01-04")).toEqual({
			date: "2027-01-04",
			status: "met",
			done: 6,
			planned: 0,
		});
		expect(status("2027-01-05")).toBe("below");
		expect(status("2027-01-06")).toBe("today");
		expect(status("2027-01-07")).toBe("planned");
		expect(status("2027-01-09")).toBe("rest");
		expect(status("2027-01-11")).toBe("rest");
		expect(status("2027-01-16")).toBe("out");
	});

	it("reparte exactamente lo que falta y descuenta lo hecho hoy", () => {
		const c = calendar({ done: 8 }, byDay);
		const planned = weeksBetween("2027-01-04", "2027-01-15")
			.flat()
			.map((d) => c.day(d).planned);
		// Faltan 28 y siete días hábiles: ritmo de 5; hoy ya va una.
		expect(c.day("2027-01-06").planned).toBe(4);
		expect(planned.reduce((a, b) => a + b, 0)).toBe(28);
		expect(c.day("2027-01-14").planned).toBe(4);
		expect(c.day("2027-01-15").status).toBe("free");
	});

	it("los días que sobran quedan libres y al cumplir la meta hoy también cuenta", () => {
		const c = calendar({ total: 3, done: 1 }, { "2027-01-06": [5, 0] });
		expect(c.day("2027-01-06").status).toBe("met");
		expect(c.day("2027-01-15").status).toBe("free");
	});

	it("compara con lo esperado, promedia y estima el final", () => {
		const c = calendar({ done: 8 }, byDay);
		expect(c.expected).toBe(8);
		expect(c.average).toBeCloseTo(8 / 3);
		// 28 áreas a 2,7 al día son 11 días hábiles desde el 7.
		expect(c.forecast).toBe("2027-01-22");
	});

	it("sin datos no estima; cerrado espera todo", () => {
		expect(calendar({ today: "2027-01-02" })).toMatchObject({
			expected: 0,
			average: null,
			forecast: null,
		});
		expect(calendar().forecast).toBeNull();
		expect(calendar({ done: 36 }).forecast).toBeNull();
		expect(calendar({ total: 5000, done: 1 }).forecast).toBeNull();
		const closed = calendar({ today: "2027-01-20", done: 30 });
		expect(closed.expected).toBe(36);
		expect(closed.day("2027-01-15")).toMatchObject({ status: "below", planned: 0 });
		const weekend = calendar({ cycle: { startsOn: "2027-01-09", endsOn: "2027-01-10" } });
		expect(weekend.expected).toBe(0);
	});
});

describe("semanas y meses", () => {
	it("las semanas van de lunes a domingo y cubren el rango", () => {
		const weeks = weeksBetween("2027-01-01", "2027-01-31");
		expect(weeks).toHaveLength(5);
		expect(weeks[0]?.[0]).toBe("2026-12-28");
		expect(weeks.at(-1)?.[6]).toBe("2027-01-31");
	});
	it("los meses pasan de un año a otro", () => {
		expect(monthsBetween("2026-12-02", "2027-01-15")).toEqual(["2026-12", "2027-01"]);
		expect(monthsBetween("2027-01-31", "2027-03-01")).toEqual(["2027-01", "2027-02", "2027-03"]);
		expect(monthsBetween("2027-01-04", "2027-01-15")).toEqual(["2027-01"]);
	});
});
