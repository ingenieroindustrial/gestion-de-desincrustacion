import { describe, expect, it } from "vite-plus/test";
import {
	defaultMonth,
	holidayDates,
	isoWeekday,
	monthGrid,
	monthRange,
	monthlyConfirmSchema,
	type MonthlyAsset,
	proposeMonth,
	stepMonth,
	weekDates,
	weekStart,
	workingDays,
	writeBudget,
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

describe("días del calendario", () => {
	it("arma las semanas de lunes a domingo que cubren el mes", () => {
		const weeks = monthGrid("2027-01");
		expect(weeks).toHaveLength(5);
		expect(weeks[0]?.[0]).toBe("2026-12-28");
		expect(weeks.at(-1)?.[6]).toBe("2027-01-31");
		expect(monthGrid("2027-02")).toHaveLength(4);
	});

	it("calcula semanas y límites del mes", () => {
		expect(weekStart("2027-01-03")).toBe("2026-12-28");
		expect(weekDates("2027-01-06")).toHaveLength(7);
		expect(isoWeekday("2027-01-03")).toBe(7);
		expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
	});
});

describe("días hábiles del mes", () => {
	it("omite fines de semana, festivos y los días que ya pasaron", () => {
		const holidays = holidayDates("2027-01-01", "2027-01-31");
		const days = workingDays("2027-01", "2027-01-08", holidays);
		expect(days[0]).toBe("2027-01-08");
		// Reyes se traslada al lunes 11 de enero (Ley Emiliani).
		expect(days).not.toContain("2027-01-11");
		expect(days.every((d) => isoWeekday(d) <= 5)).toBe(true);
		expect(days.at(-1)).toBe("2027-01-29");
		expect(workingDays("2026-12", "2027-01-08")).toEqual([]);
	});

	it("desde el día 20 propone el mes siguiente", () => {
		expect(defaultMonth("2026-12-19")).toBe("2026-12");
		expect(defaultMonth("2026-12-20")).toBe("2027-01");
		expect(stepMonth("2027-01", -1)).toBe("2026-12");
	});
});

describe("propuesta automática del mes (ADR 0027)", () => {
	const days = ["2027-01-04", "2027-01-05", "2027-01-06"];

	it("programa todo una vez y reparte la carga entre los días", () => {
		const assets = Array.from({ length: 30 }, (_, i) => asset(`A${i}`));
		const items = proposeMonth({ assets, days });
		expect(new Set(items.map((i) => i.assetId)).size).toBe(30);
		expect(days.map((d) => items.filter((i) => i.date === d).length)).toEqual([10, 10, 10]);
	});

	it("atiende primero lo vencido, luego lo nunca visitado y luego lo más antiguo", () => {
		const items = proposeMonth({
			assets: [
				asset("reciente", { lastVisit: "2026-12-20" }),
				asset("antiguo", { lastVisit: "2026-09-02" }),
				asset("nunca", { lastVisit: null }),
				asset("vencido", { lastVisit: "2026-12-21", overdue: true }),
			],
			days: ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"],
		});
		expect(items.map((i) => i.assetId)).toEqual(["vencido", "nunca", "antiguo", "reciente"]);
	});

	it("prefiere completar el día en el mismo piso", () => {
		const items = proposeMonth({
			assets: [
				asset("a1", { floorLevel: 1 }),
				asset("b2", { floorLevel: 2 }),
				asset("c1", { floorLevel: 1 }),
				asset("d2", { floorLevel: 2 }),
			],
			days: days.slice(0, 2),
		});
		expect(items.map((i) => i.assetId)).toEqual(["a1", "c1", "b2", "d2"]);
	});

	it("descuenta lo que ya está programado y no propone sin días", () => {
		const assets = Array.from({ length: 4 }, (_, i) => asset(`A${i}`));
		const items = proposeMonth({
			assets,
			days: days.slice(0, 2),
			load: { "2027-01-04": 120 },
		});
		expect(items.every((i) => i.date === "2027-01-05")).toBe(true);
		expect(proposeMonth({ assets, days: [] })).toEqual([]);
	});

	it("reparte un mes del tamaño de Kennedy sin dejar a nadie por fuera ni recargar un día", () => {
		const month = workingDays("2027-01", "2027-01-01", holidayDates("2027-01-01", "2027-01-31"));
		const assets = Array.from({ length: 227 }, (_, i) =>
			asset(`K${i}`, { floorLevel: 1 + (i % 6), minutes: i % 8 === 0 ? 20 : 45 }),
		);
		const items = proposeMonth({ assets, days: month });
		expect(items).toHaveLength(227);
		const minutes = month.map((d) =>
			items
				.filter((i) => i.date === d)
				.reduce((sum, i) => sum + (assets.find((a) => a.id === i.assetId)?.minutes ?? 0), 0),
		);
		expect(Math.max(...minutes) - Math.min(...minutes)).toBeLessThanOrEqual(90);
	});
});

describe("confirmación del mes", () => {
	const ok = { siteId: "s", month: "2027-01", items: [{ assetId: "a", date: "2027-01-04" }] };

	it("rechaza fechas de otro mes, repetidos y propuestas vacías", () => {
		expect(monthlyConfirmSchema.safeParse(ok).success).toBe(true);
		expect(monthlyConfirmSchema.safeParse({ ...ok, items: [] }).success).toBe(false);
		expect(monthlyConfirmSchema.safeParse({ ...ok, month: "2027-13" }).success).toBe(false);
		expect(
			monthlyConfirmSchema.safeParse({ ...ok, items: [{ assetId: "a", date: "2027-02-01" }] }).error
				?.issues[0]?.message,
		).toBe("Todas las fechas deben ser del mes elegido.");
		expect(
			monthlyConfirmSchema.safeParse({ ...ok, items: [ok.items[0], ok.items[0]] }).error?.issues[0]
				?.message,
		).toBe("Hay una habitación o un equipo repetido.");
	});

	it("vigila el cupo diario de escrituras de D1", () => {
		expect(writeBudget(227)).toMatchObject({ writes: 2043, limit: 50_000, blocked: false });
		expect(writeBudget(6000).blocked).toBe(true);
	});
});
