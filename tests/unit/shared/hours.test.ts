import { describe, expect, it } from "vite-plus/test";
import { autoTimes, outsideWorkHours } from "../../../src/shared/round/hours.ts";

describe("hora automática de la ronda (ADR 0031)", () => {
	it("termina al marcar la visita y empieza según la duración estándar", () => {
		expect(autoTimes("10:20", 45)).toEqual({ startTime: "09:35", endTime: "10:20" });
	});

	it("nunca se sale de la jornada de 7:00 a 17:00", () => {
		expect(autoTimes("05:40", 45)).toEqual({ startTime: "07:00", endTime: "07:45" });
		expect(autoTimes("07:10", 45)).toEqual({ startTime: "07:00", endTime: "07:45" });
		expect(autoTimes("21:15", 60)).toEqual({ startTime: "16:00", endTime: "17:00" });
		expect(autoTimes("12:00", 900)).toEqual({ startTime: "07:00", endTime: "17:00" });
	});

	it("avisa si la visita quedó por fuera de la jornada", () => {
		expect(outsideWorkHours("2026-12-22", ["07:00", "17:00"])).toBe(false);
		expect(outsideWorkHours("2026-12-22", ["06:59", null])).toBe(true);
		expect(outsideWorkHours("2026-12-22", ["", "17:01"])).toBe(true);
		expect(outsideWorkHours("2026-12-26", [])).toBe(true);
	});
});
