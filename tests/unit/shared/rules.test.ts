import { describe, expect, it } from "vite-plus/test";
import {
	DEFAULT_RULE,
	isDue,
	isoWeekday,
	type MonthlyAsset,
	nextDueMonth,
	preferredDays,
	proposeMonth,
	scheduleRulesSchema,
	weekOfMonth,
	workingDays,
} from "../../../src/shared/index.ts";

const asset = (id: string, patch: Partial<MonthlyAsset> = {}): MonthlyAsset => ({
	id,
	code: id,
	floorLevel: 1,
	minutes: 30,
	lastVisit: "2026-12-01",
	overdue: false,
	...patch,
});
const days = workingDays("2027-02", "2027-01-01");
const dayOf = (items: { assetId: string; date: string }[], id: string) =>
	items.find((i) => i.assetId === id)?.date;

describe("frecuencia", () => {
	it("calcula el mes en que vuelve a tocar, también al cambiar de año", () => {
		expect(nextDueMonth({ everyMonths: 1 }, "2026-12-04")).toBeNull();
		expect(nextDueMonth({ everyMonths: 3 }, null)).toBeNull();
		expect(nextDueMonth({ everyMonths: 3 }, "2026-11-30")).toBe("2027-02");
		expect(nextDueMonth({ everyMonths: 1 + 1 }, "2026-10-01")).toBe("2026-12");
		expect(nextDueMonth({ everyMonths: 12 }, "2026-12-04")).toBe("2027-12");
	});

	it("decide si entra en el mes; lo vencido entra y lo excluido nunca", () => {
		const rule = { ...DEFAULT_RULE, everyMonths: 3 };
		expect(isDue(rule, "2026-12-04", false, "2027-02")).toBe(false);
		expect(isDue(rule, "2026-12-04", false, "2027-03")).toBe(true);
		expect(isDue(rule, "2026-12-04", true, "2027-02")).toBe(true);
		expect(isDue(DEFAULT_RULE, "2027-02-01", false, "2027-02")).toBe(true);
		expect(isDue({ ...rule, included: false }, null, true, "2027-02")).toBe(false);
	});
});

describe("semana y día preferidos", () => {
	it("cuenta las semanas por fecha y deja del 22 en adelante en la cuarta", () => {
		expect(["01", "07", "08", "21", "22", "31"].map((d) => weekOfMonth(`2027-03-${d}`))).toEqual([
			1, 1, 2, 3, 4, 4,
		]);
	});

	it("si el día exacto no es hábil, conserva la semana y luego el día", () => {
		const pick = (preferredWeek: number | null, preferredWeekday: number | null, from = days) =>
			preferredDays({ preferredWeek, preferredWeekday }, from, isoWeekday);
		expect(pick(2, 2)).toEqual(["2027-02-09"]);
		const without = days.filter((d) => d !== "2027-02-09");
		expect(pick(2, 2, without).every((d) => weekOfMonth(d) === 2)).toBe(true);
		expect(pick(1, 2, days.slice(10)).every((d) => isoWeekday(d) === 2)).toBe(true);
		expect(pick(1, null, days.slice(10))).toEqual(days.slice(10));
	});
});

describe("propuesta con parámetros (ADR 0033)", () => {
	it("programa el mismo día lo que comparte grupo, sin importar mayúsculas ni espacios", () => {
		const others = Array.from({ length: 40 }, (_, i) => asset(`R${i}`, { floorLevel: i % 5 }));
		const items = proposeMonth({
			assets: [
				...others,
				asset("HAB-1", { groupName: "UCI norte" }),
				asset("EQ-1", { groupName: "uci  NORTE ", lastVisit: null, floorLevel: 3 }),
				asset("EQ-2", { groupName: "UCI norte", floorLevel: 4 }),
			],
			days,
		});
		expect(items).toHaveLength(43);
		const date = dayOf(items, "HAB-1");
		expect([dayOf(items, "EQ-1"), dayOf(items, "EQ-2")]).toEqual([date, date]);
	});

	it("si el grupo ya tiene día este mes, el resto va ese día mientras sigue disponible", () => {
		const input = { assets: [asset("a", { groupName: "G" })], days };
		expect(dayOf(proposeMonth({ ...input, groupDays: { g: "2027-02-17" } }), "a")).toBe(
			"2027-02-17",
		);
		expect(days).toContain(dayOf(proposeMonth({ ...input, groupDays: { g: "2027-01-05" } }), "a"));
	});

	it("respeta semana y día, y elige el menos cargado entre los que cumplen", () => {
		const items = proposeMonth({
			assets: [
				asset("a", { preferredWeek: 1 }),
				asset("b", { preferredWeek: 1 }),
				asset("c", { preferredWeekday: 5 }),
			],
			days,
			load: { "2027-02-01": 300, "2027-02-05": 300, "2027-02-12": 300, "2027-02-19": 300 },
		});
		expect([dayOf(items, "a"), dayOf(items, "b")]).toEqual(["2027-02-02", "2027-02-03"]);
		expect(dayOf(items, "c")).toBe("2027-02-26");
	});

	it("la preferencia de uno del grupo mueve a todo el grupo", () => {
		const items = proposeMonth({
			assets: [
				asset("a", { groupName: "G", overdue: true }),
				asset("b", { groupName: "G", preferredWeek: 3, preferredWeekday: 1 }),
			],
			days,
		});
		expect(items.map((i) => i.date)).toEqual(["2027-02-15", "2027-02-15"]);
	});
});

describe("validación de los parámetros", () => {
	const base = { siteId: "s", assetIds: ["a"] };
	it("acepta cambios parciales y normaliza el grupo", () => {
		const parsed = scheduleRulesSchema.parse({ ...base, rule: { groupName: "  UCI   norte " } });
		expect(parsed.rule).toEqual({ groupName: "UCI norte" });
		expect(scheduleRulesSchema.parse({ ...base, rule: { groupName: "  " } }).rule.groupName).toBe(
			null,
		);
	});
	it("rechaza cambios vacíos o fuera de rango", () => {
		for (const rule of [{}, { everyMonths: 13 }, { preferredWeekday: 6 }, { ownMinutes: 601 }])
			expect(scheduleRulesSchema.safeParse({ ...base, rule }).success).toBe(false);
	});
});
