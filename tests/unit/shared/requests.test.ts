import { describe, expect, it } from "vitest";
import {
	REQUEST_KIND_LABELS,
	REQUEST_KINDS,
	requestApproveSchema,
	requestCreateSchema,
	requestRejectSchema,
	suggestedPriority,
} from "../../../src/shared/index.ts";

describe("solicitudes ad hoc", () => {
	it("pide activo, motivo y descripción; urgente es opcional", () => {
		const ok = requestCreateSchema.parse({
			assetId: "a1",
			kind: "isolation",
			reason: "  Alta de aislado  ",
		});
		expect(ok).toEqual({
			assetId: "a1",
			kind: "isolation",
			urgent: false,
			reason: "Alta de aislado",
		});
		const bad = requestCreateSchema.safeParse({ assetId: "", kind: "scheduled", reason: "x" });
		expect(bad.success).toBe(false);
		expect(REQUEST_KINDS.every((k) => REQUEST_KIND_LABELS[k].length > 0)).toBe(true);
	});

	it("al aprobar valida la fecha y la ventana, y propone la prioridad", () => {
		expect(requestApproveSchema.parse({ scheduledDate: "2027-01-05" }).priority).toBe(3);
		const r = requestApproveSchema.safeParse({
			scheduledDate: "2027-01-05",
			windowStart: "10:00",
			windowEnd: "09:00",
		});
		expect(r.success).toBe(false);
		expect(suggestedPriority(true)).toBe(1);
		expect(suggestedPriority(false)).toBe(3);
	});

	it("el rechazo necesita una explicación", () => {
		expect(requestRejectSchema.safeParse({ note: "no" }).success).toBe(false);
		expect(requestRejectSchema.parse({ note: " Ya se hizo hoy " }).note).toBe("Ya se hizo hoy");
	});
});
