import { describe, expect, it } from "vite-plus/test";
import {
	DUE_GROUPS,
	dueGroup,
	dueLabel,
	isOverdue,
	todayInBogota,
} from "../../../src/shared/work-order/overdue.ts";

const today = "2027-01-15";

describe("marca VENCIDA", () => {
	it("vence al día siguiente de la fecha programada si sigue pendiente", () => {
		expect(isOverdue("scheduled", "2027-01-14", today)).toBe(true);
		expect(isOverdue("scheduled", today, today)).toBe(false);
	});

	it("nunca vence una orden realizada, cerrada o cancelada", () => {
		for (const status of ["done", "closed", "cancelled"] as const)
			expect(isOverdue(status, "2026-12-01", today)).toBe(false);
	});
});

describe("vencimientos de Seguimiento Biomédica", () => {
	it("agrupa por cercanía de la fecha", () => {
		expect(
			["2027-01-14", today, "2027-01-16", "2027-01-22", "2027-01-23"].map((d) =>
				dueGroup(d, today),
			),
		).toEqual(["overdue", "today", "week", "week", "later"]);
		expect(DUE_GROUPS.map((g) => g.key)).toEqual(["overdue", "today", "week", "later"]);
	});

	it("dice cuánto falta o cuánto lleva vencida, también al cambiar de mes", () => {
		expect(dueLabel(today, today)).toBe("Hoy");
		expect(dueLabel("2027-01-16", today)).toBe("Mañana");
		expect(dueLabel("2027-02-01", today)).toBe("En 17 días");
		expect(dueLabel("2027-01-14", today)).toBe("Vencida hace 1 día");
		expect(dueLabel("2026-12-31", today)).toBe("Vencida hace 15 días");
	});
});

describe("hoy en Bogotá", () => {
	it("cambia de día a las 05:00 UTC", () => {
		expect(todayInBogota(new Date("2027-01-01T04:59:59Z"))).toBe("2026-12-31");
		expect(todayInBogota(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01");
	});
});
