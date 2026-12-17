import { describe, expect, it } from "vitest";
import {
	calendarRange,
	canMove,
	densityLevel,
	hhmmOf,
	layoutLanes,
	minutesOfDay,
	monthGrid,
	moveWindowStart,
	sequenceCrewDay,
	shiftWindow,
	snapMinutes,
	stepAnchor,
	timelineHours,
	weekDates,
	weekStart,
	windowStartingAt,
} from "../../../src/shared/index.ts";

describe("rejillas del calendario", () => {
	it("arma las semanas de lunes a domingo que cubren el mes", () => {
		const weeks = monthGrid("2027-01");
		expect(weeks).toHaveLength(5);
		expect(weeks[0]?.[0]).toBe("2026-12-28");
		expect(weeks.at(-1)?.[6]).toBe("2027-01-31");
		expect(weeks.every((w) => w.length === 7)).toBe(true);
	});

	it("no agrega una semana vacía cuando el mes empieza en lunes", () => {
		const weeks = monthGrid("2027-02");
		expect(weeks).toHaveLength(4);
		expect(weeks[0]?.[0]).toBe("2027-02-01");
		expect(weeks.at(-1)?.[6]).toBe("2027-02-28");
	});

	it("calcula la semana de una fecha", () => {
		expect(weekStart("2027-01-03")).toBe("2026-12-28");
		expect(weekDates("2027-01-06")).toEqual([
			"2027-01-04",
			"2027-01-05",
			"2027-01-06",
			"2027-01-07",
			"2027-01-08",
			"2027-01-09",
			"2027-01-10",
		]);
	});

	it("da el rango de cada vista", () => {
		expect(calendarRange("day", "2027-01-06")).toEqual({
			from: "2027-01-06",
			to: "2027-01-06",
		});
		expect(calendarRange("week", "2027-01-06")).toEqual({
			from: "2027-01-04",
			to: "2027-01-10",
		});
		expect(calendarRange("month", "2027-01-20")).toEqual({
			from: "2026-12-28",
			to: "2027-01-31",
		});
	});

	it("avanza y retrocede por período", () => {
		expect(stepAnchor("day", "2027-01-31", 1)).toBe("2027-02-01");
		expect(stepAnchor("week", "2027-01-06", -1)).toBe("2026-12-30");
		expect(stepAnchor("month", "2027-01-31", 1)).toBe("2027-02-01");
		expect(stepAnchor("month", "2027-01-15", -1)).toBe("2026-12-01");
	});
});

describe("densidad y movimientos", () => {
	it("clasifica la carga frente a la capacidad", () => {
		expect(densityLevel(0, 480)).toBe("empty");
		expect(densityLevel(100, 480)).toBe("low");
		expect(densityLevel(300, 480)).toBe("medium");
		expect(densityLevel(450, 480)).toBe("high");
		expect(densityLevel(500, 480)).toBe("over");
		expect(densityLevel(30, 0)).toBe("over");
	});

	it("solo deja mover órdenes que no han empezado", () => {
		expect(canMove("scheduled")).toBe(true);
		expect(canMove("assigned")).toBe(true);
		expect(canMove("in_progress")).toBe(false);
		expect(canMove("closed")).toBe(false);
	});

	it("convierte y redondea horas", () => {
		expect(minutesOfDay("07:30")).toBe(450);
		expect(hhmmOf(450)).toBe("07:30");
		expect(hhmmOf(5)).toBe("00:05");
		expect(snapMinutes(22)).toBe(15);
		expect(snapMinutes(23)).toBe(30);
		expect(snapMinutes(-8)).toBe(-15);
	});

	it("desplaza la ventana conservando la duración y sin cruzar la medianoche", () => {
		expect(shiftWindow("07:00", "08:30", 50)).toEqual({
			start: "07:45",
			end: "09:15",
		});
		expect(shiftWindow("07:00", "08:00", -61)).toEqual({
			start: "06:00",
			end: "07:00",
		});
		expect(shiftWindow("22:00", "23:30", 60)).toBeNull();
		expect(shiftWindow("00:30", "01:00", -45)).toBeNull();
		expect(windowStartingAt("07:00", "08:30", "13:10")).toEqual({
			start: "13:10",
			end: "14:40",
		});
	});
});

describe("carriles y línea de tiempo", () => {
	it("pone en carriles distintos las órdenes que se cruzan", () => {
		const lanes = layoutLanes([
			{ id: "a", start: 420, end: 480 },
			{ id: "b", start: 450, end: 510 },
			{ id: "c", start: 480, end: 540 },
			{ id: "d", start: 600, end: 660 },
		]);
		expect(lanes.get("a")).toEqual({ lane: 0, lanes: 2 });
		expect(lanes.get("b")).toEqual({ lane: 1, lanes: 2 });
		expect(lanes.get("c")).toEqual({ lane: 0, lanes: 2 });
		expect(lanes.get("d")).toEqual({ lane: 0, lanes: 1 });
	});

	it("amplía las horas visibles para que quepan todas las órdenes", () => {
		expect(timelineHours([])).toEqual([6, 20]);
		expect(
			timelineHours([
				{ start: 330, end: 400 },
				{ start: 1200, end: 1290 },
			]),
		).toEqual([5, 22]);
		expect(timelineHours([{ start: 0, end: 1439 }])).toEqual([0, 24]);
	});
});

describe("jornada estimada de la cuadrilla", () => {
	it("encadena las órdenes sin empezar antes de su ventana y marca las tardías", () => {
		const slots = sequenceCrewDay([
			{ id: "b", start: 420, end: 1140, minutes: 60, priority: 2, code: "DES-2" },
			{ id: "a", start: 420, end: 1140, minutes: 30, priority: 1, code: "DES-3" },
			{ id: "c", start: 600, end: 640, minutes: 60, priority: 2, code: "DES-1" },
			{ id: "d", start: 420, end: 500, minutes: 0, priority: 3, code: "DES-4" },
		]);
		expect(slots.get("a")).toEqual({ start: 420, end: 450, late: false });
		expect(slots.get("b")).toEqual({ start: 450, end: 510, late: false });
		expect(slots.get("d")).toEqual({ start: 510, end: 511, late: true });
		expect(slots.get("c")).toEqual({ start: 600, end: 660, late: true });
	});

	it("corre el inicio de la ventana y solo alarga el fin si hace falta", () => {
		expect(moveWindowStart("07:00", "19:00", 125, 30)).toEqual({ start: "09:00", end: "19:00" });
		expect(moveWindowStart("07:00", "08:00", 60, 45)).toEqual({ start: "08:00", end: "08:45" });
		expect(moveWindowStart("07:00", "19:00", -480, 30)).toBeNull();
		expect(moveWindowStart("22:00", "23:00", 90, 60)).toBeNull();
	});
});
