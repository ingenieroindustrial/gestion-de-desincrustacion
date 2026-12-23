import { describe, expect, it } from "vite-plus/test";
import {
	addDays,
	bogotaHhmm,
	bogotaInstant,
	bulkRequestSchema,
	markDoneSchema,
	workOrderCreateSchema,
	workOrderQuerySchema,
	workOrderUpdateSchema,
} from "../../../src/shared/schemas/work-orders.ts";

describe("programación: fechas de Bogotá", () => {
	it("convierte hora local a UTC y de vuelta", () => {
		expect(bogotaInstant("2027-01-12", "19:30")).toBe("2027-01-13T00:30:00.000Z");
		expect(bogotaHhmm("2027-01-13T00:30:00.000Z")).toBe("19:30");
		expect(addDays("2027-02-27", 2)).toBe("2027-03-01");
		expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
	});
});

describe("programación: esquemas", () => {
	it("OD puntual", () => {
		const ok = workOrderCreateSchema.parse({
			assetId: "a",
			scheduledDate: "2027-01-12",
			kind: "terminal",
		});
		expect(ok.priority).toBe(3);
		const bad = workOrderCreateSchema.safeParse({
			assetId: "a",
			scheduledDate: "2027-01-12",
			kind: "isolation",
			windowStart: "10:00",
			windowEnd: "09:00",
		});
		expect(bad.error?.issues[0]?.path).toEqual(["windowEnd"]);
		// Lo programado sale solo de un ciclo.
		expect(
			workOrderCreateSchema.safeParse({
				assetId: "a",
				scheduledDate: "2027-01-12",
				kind: "scheduled",
			}).success,
		).toBe(false);
	});

	it("edición y fecha de realización", () => {
		expect(workOrderUpdateSchema.safeParse({}).success).toBe(false);
		expect(workOrderUpdateSchema.safeParse({ priority: 1 }).success).toBe(true);
		expect(markDoneSchema.parse({})).toEqual({});
		expect(markDoneSchema.safeParse({ doneOn: "20/01/2027" }).success).toBe(false);
	});

	it("acciones masivas", () => {
		expect(bulkRequestSchema.safeParse({ ids: ["a"], action: "move", days: 0 }).success).toBe(
			false,
		);
		expect(bulkRequestSchema.safeParse({ ids: ["a"], action: "move", days: 3 }).success).toBe(true);
		expect(bulkRequestSchema.safeParse({ ids: [], action: "cancel", reason: "Obra" }).success).toBe(
			false,
		);
	});

	it("filtros", () => {
		expect(workOrderQuerySchema.parse({})).toEqual({ sort: "date", dir: "asc" });
		expect(workOrderQuerySchema.safeParse({ statuses: ["nope"] }).success).toBe(false);
		expect(workOrderQuerySchema.safeParse({ round: "signed", overdue: true }).success).toBe(true);
	});
});
