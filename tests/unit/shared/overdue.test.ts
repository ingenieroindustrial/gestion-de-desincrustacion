import { describe, expect, it } from "vite-plus/test";
import { isOverdue, overdueAgeBucket } from "../../../src/shared/work-order/overdue.ts";

describe("marca VENCIDA", () => {
	const end = "2026-12-10T22:00:00Z";
	it("vence si la ventana terminó y la OD sigue abierta", () => {
		expect(isOverdue("assigned", end, "2026-12-10T22:00:01Z")).toBe(true);
		expect(isOverdue("assigned", end, "2026-12-10T21:59:59Z")).toBe(false);
	});
	it("nunca vence una OD cerrada o cancelada", () => {
		expect(isOverdue("closed", end, "2027-01-01T00:00:00Z")).toBe(false);
		expect(isOverdue("cancelled", end, "2027-01-01T00:00:00Z")).toBe(false);
	});
	it("clasifica la antigüedad en los tramos del tablero", () => {
		expect(overdueAgeBucket(end, "2026-12-11T10:00:00Z")).toBe("0-24h");
		expect(overdueAgeBucket(end, "2026-12-12T22:00:00Z")).toBe("1-3d");
		expect(overdueAgeBucket(end, "2026-12-14T22:00:01Z")).toBe(">3d");
	});
});
