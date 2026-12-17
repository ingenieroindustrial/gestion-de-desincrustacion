import { describe, expect, it } from "vitest";
import {
	buildPlan,
	calendarDates,
	daysBetween,
	fromRrule,
	holidayDates,
	holidaysForYear,
	isoWeekday,
	monthRange,
	monthsBetween,
	type PlanContext,
	type PlanRules,
	type Recurrence,
	recurrenceSchema,
	schedulePlanSchema,
	toRrule,
	writeBudget,
} from "../../../src/shared/index.ts";

describe("festivos de Colombia", () => {
	it("calcula Ley Emiliani y Semana Santa", () => {
		const dates = holidaysForYear(2027).map((h) => h.date);
		expect(dates).toContain("2027-01-01");
		expect(dates).toContain("2027-01-11"); // Reyes Magos, corrido al lunes
		expect(dates).toContain("2027-03-25"); // Jueves Santo
		expect(dates).toContain("2027-03-26"); // Viernes Santo
		expect(dates).not.toContain("2027-01-06");
	});

	it("aplica los ajustes del Administrador", () => {
		const list = holidaysForYear(2027, [
			{ date: "2027-01-01", name: "", kind: "disabled" },
			{ date: "2027-02-14", name: "Aniversario", kind: "added" },
			{ date: "2027-03-25", name: "repetido", kind: "added" },
			{ date: "2028-05-05", name: "otro año", kind: "added" },
		]);
		expect(list.find((h) => h.date === "2027-01-01")?.disabled).toBe(true);
		expect(list.find((h) => h.date === "2027-02-14")).toMatchObject({ source: "added" });
		expect(list.find((h) => h.date === "2027-03-25")?.source).toBe("calculated");
		expect(list.some((h) => h.date.startsWith("2028"))).toBe(false);
		const set = holidayDates("2026-12-20", "2027-01-15", [
			{ date: "2027-01-01", name: "", kind: "disabled" },
		]);
		expect([...set]).toEqual(["2026-12-25", "2027-01-11"]);
	});
});

describe("recurrencia", () => {
	it("convierte a RRULE y de vuelta", () => {
		const cases: Recurrence[] = [
			{ kind: "rules" },
			{ kind: "interval", everyDays: 15 },
			{ kind: "weekly", weekdays: [3, 1], everyWeeks: 2 },
			{ kind: "monthly", monthDay: 10 },
		];
		expect(cases.map((c) => toRrule(c))).toEqual([
			"FREQ=DAILY;X-SOURCE=FREQUENCY_RULES",
			"FREQ=DAILY;INTERVAL=15",
			"FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE",
			"FREQ=MONTHLY;BYMONTHDAY=10",
		]);
		expect(fromRrule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE")).toEqual({
			kind: "weekly",
			weekdays: [1, 3],
			everyWeeks: 2,
		});
		expect(fromRrule("FREQ=DAILY;X-SOURCE=FREQUENCY_RULES")).toEqual({ kind: "rules" });
		expect(fromRrule("FREQ=DAILY;INTERVAL=7")).toEqual({ kind: "interval", everyDays: 7 });
		expect(fromRrule("FREQ=MONTHLY;BYMONTHDAY=3")).toEqual({ kind: "monthly", monthDay: 3 });
		expect(fromRrule("FREQ=WEEKLY")).toBeNull();
		expect(fromRrule("FREQ=YEARLY")).toBeNull();
		expect(fromRrule("FREQ=MONTHLY;BYMONTHDAY=31")).toBeNull();
	});

	it("valida con mensajes en español", () => {
		const r = recurrenceSchema.safeParse({ kind: "monthly", monthDay: 30 });
		expect(r.success ? "" : r.error.issues[0]?.message).toBe("Use un día entre 1 y 28.");
	});

	it("genera fechas semanales y mensuales", () => {
		expect(isoWeekday("2027-01-03")).toBe(7);
		expect(daysBetween("2027-01-01", "2027-02-01")).toBe(31);
		// 4 de enero de 2027 es lunes.
		expect(
			calendarDates(
				{ kind: "weekly", weekdays: [1, 5], everyWeeks: 2 },
				"2027-01-04",
				"2027-01-31",
			),
		).toEqual(["2027-01-04", "2027-01-08", "2027-01-18", "2027-01-22"]);
		expect(calendarDates({ kind: "monthly", monthDay: 5 }, "2026-11-10", "2027-02-04")).toEqual([
			"2026-12-05",
			"2027-01-05",
		]);
	});

	it("parte el rango en tramos mensuales", () => {
		expect(monthsBetween("2026-11-15", "2027-01-10")).toEqual(["2026-11", "2026-12", "2027-01"]);
		expect(monthRange("2027-02", "2027-01-15", "2027-12-31")).toEqual({
			from: "2027-02-01",
			to: "2027-02-28",
		});
		expect(monthRange("2027-01", "2027-01-15", "2027-01-20")).toEqual({
			from: "2027-01-15",
			to: "2027-01-20",
		});
	});
});

describe("esquema del plan", () => {
	const base = {
		name: "UCI enero",
		siteId: "s1",
		selection: { unitIds: ["u1"] },
		recurrence: { kind: "rules" },
		startsOn: "2027-01-01",
		endsOn: "2027-01-31",
	};
	const msg = (v: unknown) => {
		const r = schedulePlanSchema.safeParse(v);
		return r.success ? null : r.error.issues[0]?.message;
	};
	it("acepta un plan válido con valores por defecto", () => {
		expect(schedulePlanSchema.parse(base)).toMatchObject({
			windowStart: null,
			distributeByCrew: true,
		});
	});
	it("rechaza fechas y ventanas incoherentes", () => {
		expect(msg({ ...base, endsOn: "2026-12-01" })).toMatch(/posterior a la de inicio/);
		expect(msg({ ...base, endsOn: "2028-01-02" })).toMatch(/máximo un año/);
		expect(msg({ ...base, windowStart: "08:00" })).toMatch(/o ninguna/);
		expect(msg({ ...base, windowStart: "10:00", windowEnd: "09:00" })).toMatch(/posterior/);
	});
});

const unit = (id: string, over: Partial<PlanContext["units"][number]> = {}) => ({
	id,
	name: id,
	windowStart: "07:00",
	windowEnd: "19:00",
	skipSundays: true,
	skipHolidays: true,
	...over,
});
const asset = (id: string, over: Partial<PlanContext["assets"][number]> = {}) => ({
	id,
	code: id.toUpperCase(),
	unitId: "u1",
	minutes: 60,
	everyDays: 7,
	status: "active" as const,
	...over,
});
const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({
	assets: [asset("a1")],
	units: [unit("u1")],
	crews: [
		{ id: "c1", name: "Mañana", capacityMinutes: 120, workDays: [1, 2, 3, 4, 5, 6] },
		{ id: "c2", name: "Tarde", capacityMinutes: 120, workDays: [1, 2, 3, 4, 5, 6] },
	],
	holidays: [],
	load: [],
	taken: [],
	...over,
});
const rules = (over: Partial<PlanRules> = {}): PlanRules => ({
	recurrence: { kind: "rules" },
	startsOn: "2027-01-04",
	endsOn: "2027-01-31",
	windowStart: null,
	windowEnd: null,
	distributeByCrew: true,
	...over,
});

describe("plan masivo", () => {
	it("usa la frecuencia configurada y la ventana del servicio", () => {
		const r = buildPlan(rules(), ctx());
		expect(r.orders.map((o) => o.date)).toEqual([
			"2027-01-04",
			"2027-01-11",
			"2027-01-18",
			"2027-01-25",
		]);
		expect(r.orders[0]).toMatchObject({ windowStart: "07:00", windowEnd: "19:00", crewId: "c1" });
		expect(r.days).toHaveLength(28);
	});

	it("reparte los desfases para no amontonar el primer día", () => {
		const r = buildPlan(
			rules({ recurrence: { kind: "interval", everyDays: 3 }, endsOn: "2027-01-06" }),
			ctx({ assets: [asset("a1"), asset("a2"), asset("a3")] }),
		);
		expect(new Set(r.orders.map((o) => o.date)).size).toBe(3);
	});

	it("corre domingos y festivos según el servicio", () => {
		const r = buildPlan(
			rules({ recurrence: { kind: "weekly", weekdays: [7], everyWeeks: 1 }, endsOn: "2027-01-17" }),
			ctx({
				assets: [asset("a1"), asset("a2", { unitId: "u2" })],
				units: [unit("u1"), unit("u2", { skipSundays: false })],
				holidays: ["2027-01-11"],
			}),
		);
		const a1 = r.orders.filter((o) => o.assetId === "a1").map((o) => o.date);
		// 10/01 es domingo y 11/01 festivo: pasa al martes 12/01; el 17/01 cierra el plan
		// y se corre hacia atrás, al sábado 16/01.
		expect(a1).toEqual(["2027-01-12", "2027-01-16"]);
		const a2 = r.orders.filter((o) => o.assetId === "a2").map((o) => o.date);
		expect(a2).toEqual(["2027-01-10", "2027-01-17"]);
		expect(r.moved).toBe(2);
		expect(r.orders.filter((o) => o.moved)).toHaveLength(2);
	});

	it("une ocurrencias que caen el mismo día al correrse", () => {
		const r = buildPlan(
			rules({
				recurrence: { kind: "weekly", weekdays: [7, 1], everyWeeks: 1 },
				startsOn: "2027-01-17",
				endsOn: "2027-01-18",
			}),
			ctx(),
		);
		expect(r.orders.map((o) => o.date)).toEqual(["2027-01-18"]);
		expect(r.merged).toBe(1);
	});

	it("corre hacia atrás al final y avisa si no hay día permitido", () => {
		const r = buildPlan(
			rules({
				recurrence: { kind: "monthly", monthDay: 10 },
				startsOn: "2027-01-10",
				endsOn: "2027-01-10",
			}),
			ctx(),
		);
		expect(r.orders).toHaveLength(0);
		expect(r.conflicts).toEqual([
			{ assetId: "a1", assetCode: "A1", date: "2027-01-10", kind: "no_allowed_day" },
		]);
		const back = buildPlan(
			rules({
				recurrence: { kind: "monthly", monthDay: 10 },
				startsOn: "2027-01-08",
				endsOn: "2027-01-10",
			}),
			ctx(),
		);
		expect(back.orders.map((o) => o.date)).toEqual(["2027-01-09"]);
	});

	it("detecta conflictos de activo", () => {
		const r = buildPlan(
			rules({ endsOn: "2027-01-10" }),
			ctx({
				assets: [
					asset("a1"),
					asset("a2", { status: "out_of_service" }),
					asset("a3", { everyDays: null }),
				],
				taken: [{ assetId: "a1", date: "2027-01-04" }],
			}),
		);
		expect(r.conflicts.map((c) => c.kind).sort()).toEqual([
			"already_scheduled",
			"no_frequency",
			"out_of_service",
		]);
		expect(r.orders).toHaveLength(0);
	});

	it("reparte por cuadrilla con la carga existente y marca sobrecargas", () => {
		const r = buildPlan(
			rules({ recurrence: { kind: "interval", everyDays: 30 }, endsOn: "2027-01-04" }),
			ctx({
				assets: [asset("a1"), asset("a2"), asset("a3"), asset("a4", { minutes: 90 })],
				load: [
					{ date: "2027-01-04", crewId: "c1", minutes: 60 },
					{ date: "2027-01-04", crewId: null, minutes: 30 },
					{ date: "2027-02-01", crewId: "c1", minutes: 999 },
				],
			}),
		);
		const crews = r.orders.map((o) => o.crewId);
		expect(crews.filter((c) => c === "c2")).toHaveLength(2);
		expect(r.days[0]).toMatchObject({
			plannedMinutes: 270,
			minutes: 360,
			capacity: 240,
			overloaded: true,
		});
	});

	it("deja sin cuadrilla si no se reparte o nadie trabaja ese día", () => {
		const noCrew = buildPlan(rules({ distributeByCrew: false, endsOn: "2027-01-04" }), ctx());
		expect(noCrew.orders[0]?.crewId).toBeNull();
		const sunday = buildPlan(
			rules({ startsOn: "2027-01-03", endsOn: "2027-01-03" }),
			ctx({ units: [unit("u1", { skipSundays: false })] }),
		);
		expect(sunday.orders[0]?.crewId).toBeNull();
		expect(sunday.days[0]).toMatchObject({ capacity: 0, overloaded: true });
	});

	it("un tramo coincide con el plan completo", () => {
		const c = ctx({
			assets: ["a1", "a2", "a3", "a4", "a5"].map((id) => asset(id, { everyDays: 5 })),
		});
		const all = buildPlan(rules(), c);
		const chunk = buildPlan(rules(), c, { from: "2027-01-11", to: "2027-01-17" });
		expect(chunk.orders).toEqual(
			all.orders.filter((o) => o.date >= "2027-01-11" && o.date <= "2027-01-17"),
		);
		expect(chunk.days).toHaveLength(7);
	});

	it("respeta la ventana del plan", () => {
		const r = buildPlan(
			rules({ windowStart: "18:00", windowEnd: "22:00", endsOn: "2027-01-04" }),
			ctx({ units: [] }),
		);
		expect(r.orders[0]).toMatchObject({ windowStart: "18:00", windowEnd: "22:00" });
	});

	it("calcula el costo en escrituras", () => {
		expect(writeBudget(1000)).toEqual({
			writes: 9000,
			limit: 50_000,
			quota: 100_000,
			blocked: false,
		});
		expect(writeBudget(6000).blocked).toBe(true);
		expect(writeBudget(1000, 0.05).blocked).toBe(true);
	});
});
