import { describe, expect, it } from "vite-plus/test";
import {
	DAY_MAX_MINUTES,
	dayOverflow,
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

describe("máximo de 10 horas por día (ADR 0044)", () => {
	const days = ["2027-01-04", "2027-01-05"];
	const minutesOf = (assets: MonthlyAsset[], items: { assetId: string; date: string }[]) =>
		days.map((d) =>
			items
				.filter((i) => i.date === d)
				.reduce((sum, i) => sum + (assets.find((a) => a.id === i.assetId)?.minutes ?? 0), 0),
		);

	it("llena los días sin pasarse y deja por fuera lo que no cabe", () => {
		expect(DAY_MAX_MINUTES).toBe(600);
		const assets = Array.from({ length: 15 }, (_, i) => asset(`A${i}`, { minutes: 90 }));
		const items = proposeMonth({ assets, days });
		expect(minutesOf(assets, items)).toEqual([540, 540]);
		expect(items).toHaveLength(12);
	});

	it("cuenta lo ya programado y cambia de día si el preferido está lleno", () => {
		const items = proposeMonth({
			assets: [asset("lunes", { preferredWeekday: 1 })],
			days,
			load: { "2027-01-04": 590 },
		});
		expect(items).toEqual([{ assetId: "lunes", date: "2027-01-05" }]);
	});

	it("no separa un grupo: si no cabe en su día, queda por fuera", () => {
		const items = proposeMonth({
			assets: [asset("g", { groupName: "UCI" }), asset("suelto")],
			days,
			load: { "2027-01-04": 590 },
			groupDays: { uci: "2027-01-04" },
		});
		expect(items.map((i) => i.assetId)).toEqual(["suelto"]);
	});

	it("con las duraciones reales de Kennedy cabe todo enero", () => {
		const month = workingDays("2027-01", "2027-01-01", holidayDates("2027-01-01", "2027-01-31"));
		const kinds: [number, number][] = [
			[130, 30],
			[29, 85],
			[23, 20],
			[15, 15],
			[8, 25],
			[7, 105],
			[4, 180],
			[3, 90],
			[3, 120],
			[2, 15],
			[1, 120],
			[1, 20],
			[1, 30],
		];
		const assets = kinds.flatMap(([n, minutes], k) =>
			Array.from({ length: n }, (_, i) =>
				asset(`K${k}-${i}`, { minutes, floorLevel: 1 + (i % 6) }),
			),
		);
		expect(assets).toHaveLength(227);
		const items = proposeMonth({ assets, days: month });
		expect(items).toHaveLength(227);
		for (const d of month) {
			const total = items
				.filter((i) => i.date === d)
				.reduce((sum, i) => sum + (assets.find((a) => a.id === i.assetId)?.minutes ?? 0), 0);
			expect(total).toBeLessThanOrEqual(DAY_MAX_MINUTES);
		}
	});

	it("explica por qué no cabe", () => {
		expect(dayOverflow(570, 30)).toBeUndefined();
		expect(dayOverflow(570, 60)).toBe(
			"Ese día quedaría con 10 h 30 min de actividades y el máximo es 10 h.",
		);
	});
});

describe("carga nivelada entre días (ADR 0044)", () => {
	const january = workingDays("2027-01", "2027-01-01", holidayDates("2027-01-01", "2027-01-31"));
	const many = (prefix: string, n: number, minutes: number, patch: Partial<MonthlyAsset> = {}) =>
		Array.from({ length: n }, (_, i) =>
			asset(`${prefix}${i}`, { minutes, floorLevel: 1 + (i % 6), ...patch }),
		);
	const rooms = [
		...many("H", 130, 30),
		...many("U", 29, 85),
		...many("A", 31, 20),
		...many("Q", 7, 105, { lastVisit: "2026-09-20" }),
	];
	const equipment = [
		...many("AU", 4, 180, { lastVisit: null }),
		...many("E", 7, 110),
		...many("C", 17, 15),
	];
	const byId = new Map([...rooms, ...equipment].map((a) => [a.id, a]));

	/** Genera por partes, como al programar con un filtro y después con otro. */
	const inSteps = (days: string[], steps: MonthlyAsset[][]) => {
		const dates = new Map<string, string>();
		const load = () => {
			const out: Record<string, number> = {};
			for (const [id, d] of dates) out[d] = (out[d] ?? 0) + (byId.get(id)?.minutes ?? 0);
			return out;
		};
		for (const step of steps) {
			const movable = [...dates].map(([id, date]) => ({
				asset: byId.get(id) as MonthlyAsset,
				date,
			}));
			for (const i of proposeMonth({
				assets: step.filter((a) => !dates.has(a.id)),
				days,
				load: load(),
				movable,
			}))
				dates.set(i.assetId, i.date);
		}
		const totals = load();
		return { dates, minutes: days.map((d) => totals[d] ?? 0) };
	};

	it.each([
		["todo junto", [[...rooms, ...equipment]]],
		["habitaciones y luego equipos", [rooms, equipment]],
		["equipos y luego habitaciones", [equipment, rooms]],
	])("deja los días parejos: %s", (_, steps) => {
		const { dates, minutes } = inSteps(january, steps);
		expect(dates.size).toBe(rooms.length + equipment.length);
		expect(Math.max(...minutes)).toBeLessThanOrEqual(DAY_MAX_MINUTES);
		expect(Math.max(...minutes) - Math.min(...minutes)).toBeLessThanOrEqual(60);
	});

	it("con pocos días, repetir «Programar lo que falta» no pasa de 10 horas", () => {
		const all = [...rooms, ...equipment];
		const { dates, minutes } = inSteps(january.slice(0, 7), [rooms, all, all, all]);
		expect(dates.size).toBeLessThan(all.length);
		expect(Math.max(...minutes)).toBeLessThanOrEqual(DAY_MAX_MINUTES);
	});

	it("no agrega nada a un día lleno, ni siquiera como primera visita", () => {
		expect(
			proposeMonth({ assets: [asset("a")], days: ["2027-01-04"], load: { "2027-01-04": 600 } }),
		).toEqual([]);
	});

	it("nivelar no aplaza lo vencido", () => {
		const level = (overdue: boolean) =>
			proposeMonth({
				assets: [],
				days: ["2027-01-04", "2027-01-05"],
				load: { "2027-01-04": 200 },
				movable: ["a", "b"].map((id) => ({
					asset: asset(id, { minutes: 100, overdue }),
					date: "2027-01-04",
				})),
			}).map((i) => i.date);
		expect(level(false)).toEqual(["2027-01-04", "2027-01-05"]);
		expect(level(true)).toEqual(["2027-01-04", "2027-01-04"]);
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
