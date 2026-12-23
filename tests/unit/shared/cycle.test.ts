import { describe, expect, it } from "vite-plus/test";
import {
	areaRulesSchema,
	canOpenCycle,
	cycleEnd,
	cycleLength,
	cyclePace,
	holidayDates,
	openCycleSchema,
	proposedStart,
	workingDaysBetween,
} from "../../../src/shared/index.ts";

const cycle = { startsOn: "2027-01-04", endsOn: "2027-02-17" };
const holidays = holidayDates(cycle.startsOn, cycle.endsOn);
const pace = (patch: Partial<Parameters<typeof cyclePace>[0]> = {}) =>
	cyclePace({
		cycle,
		total: 227,
		done: 0,
		doneToday: 0,
		goal: 11,
		today: "2027-01-04",
		holidays,
		...patch,
	});

describe("ciclo de mes y medio (ADR 0046)", () => {
	it("dura 45 días de calendario contando el primero y el último", () => {
		expect(cycleEnd("2027-01-04")).toBe("2027-02-17");
		expect(cycleLength(cycle)).toBe(45);
	});

	it("cuenta días hábiles sin sábados, domingos ni festivos", () => {
		const days = workingDaysBetween(cycle.startsOn, cycle.endsOn, holidays);
		expect(days).toHaveLength(32);
		expect(days).not.toContain("2027-01-11");
	});

	it("calcula el ritmo que falta y si alcanza con la meta", () => {
		expect(pace()).toEqual({
			state: "open",
			remaining: 227,
			daysLeft: 32,
			perDay: 8,
			onTrack: true,
		});
		expect(pace({ goal: 7 }).onTrack).toBe(false);
	});

	it("el ritmo no cambia a medida que se avanza en el día", () => {
		expect(pace({ done: 8, doneToday: 8 }).perDay).toBe(pace().perDay);
	});

	it("reconoce el ciclo por empezar, terminado y cerrado con pendientes", () => {
		expect(pace({ today: "2027-01-01" })).toMatchObject({ state: "upcoming", daysLeft: 32 });
		expect(pace({ done: 227 })).toMatchObject({ state: "complete", perDay: 0, onTrack: true });
		expect(pace({ done: 200, today: "2027-02-18" })).toMatchObject({
			state: "ended",
			remaining: 27,
			daysLeft: 0,
			perDay: null,
			onTrack: false,
		});
	});

	it("abre otro solo si el último cerró o quedó completo", () => {
		expect(canOpenCycle(null, "2027-01-04")).toBe(true);
		expect(canOpenCycle({ ...cycle, pending: 3 }, "2027-02-17")).toBe(false);
		expect(canOpenCycle({ ...cycle, pending: 3 }, "2027-02-18")).toBe(true);
		expect(canOpenCycle({ ...cycle, pending: 0 }, "2027-02-01")).toBe(true);
	});

	it("propone empezar hoy, después del inicio del último", () => {
		expect(proposedStart(null, "2027-01-04")).toBe("2027-01-04");
		expect(proposedStart({ ...cycle, pending: 3 }, "2027-02-20")).toBe("2027-02-20");
		expect(proposedStart({ ...cycle, pending: 0 }, "2027-02-10")).toBe("2027-02-10");
		expect(proposedStart({ ...cycle, pending: 0 }, "2027-01-04")).toBe("2027-01-05");
	});

	it("valida las fechas y los parámetros", () => {
		const open = (endsOn: string) =>
			openCycleSchema.safeParse({ siteId: "s1", startsOn: "2027-01-04", endsOn }).success;
		expect(open("2027-02-17")).toBe(true);
		expect(open("2027-01-03")).toBe(false);
		expect(open("2027-12-31")).toBe(false);
		const rule = (value: object) =>
			areaRulesSchema.safeParse({ siteId: "s1", assetIds: ["a"], rule: value }).success;
		expect(rule({ included: false })).toBe(true);
		expect(rule({ ownMinutes: null })).toBe(true);
		expect(rule({ ownMinutes: 2 })).toBe(false);
		expect(rule({})).toBe(false);
	});
});
