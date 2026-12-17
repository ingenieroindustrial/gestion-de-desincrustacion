import { describe, expect, it } from "vite-plus/test";
import {
	formatDate,
	formatDateTime,
	formatIsoDay,
	formatMonth,
	formatInteger,
	formatPercent,
	formatPointDelta,
	formatRlu,
	formatTime,
} from "../../../src/shared/format.ts";

describe("formatos es-CO", () => {
	it("separa miles con punto", () => {
		expect(formatInteger(1250)).toBe("1.250");
		expect(formatInteger(250)).toBe("250");
		expect(formatRlu(12500)).toBe("12.500\u00a0RLU");
	});

	it("muestra porcentajes y diferencias en puntos", () => {
		expect(formatPercent(0.873)).toBe("87,3\u00a0%");
		expect(formatPointDelta(0.021)).toBe("+2,1\u00a0pp");
		expect(formatPointDelta(-0.05)).toBe("−5,0\u00a0pp");
		expect(formatPointDelta(0)).toBe("±0,0\u00a0pp");
	});

	it("muestra fechas y horas en Bogotá con reloj de 24 h", () => {
		// 03:30 UTC del 16/12 son las 22:30 del 15/12 en Bogotá (UTC−5).
		expect(formatDate("2026-12-16T03:30:00Z")).toBe("15/12/2026");
		expect(formatTime("2026-12-16T03:30:00Z")).toBe("22:30");
		expect(formatDateTime(new Date("2026-12-16T18:05:00Z"))).toBe("16/12/2026 13:05");
	});

	it("formatea fechas de calendario y meses sin zona horaria", () => {
		expect(formatIsoDay("2027-01-04")).toBe("04/01/2027");
		expect(formatMonth("2027-02")).toBe("febrero de 2027");
		expect(formatMonth("2027-13")).toBe(" de 2027");
	});
});
