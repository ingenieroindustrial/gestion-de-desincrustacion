import { describe, expect, it } from "vite-plus/test";
import {
	MAX_BATCH_WRITE_SHARE_KEY,
	protocolStepsSchema,
} from "../../../src/shared/schemas/catalog.ts";
import { hhmmSchema, isoDateSchema, minutesOfDay } from "../../../src/shared/schemas/common.ts";
import {
	BATCH_SOURCE_LABELS,
	WORK_ORDER_KINDS,
	WORK_ORDER_KIND_LABELS,
} from "../../../src/shared/schemas/scheduling.ts";

const firstMessage = (r: { success: boolean; error?: { issues: Array<{ message: string }> } }) =>
	r.error?.issues[0]?.message;

describe("esquemas comunes de horas, fechas y días", () => {
	it("acepta horas de 24 h y rechaza las demás con un mensaje claro", () => {
		expect(hhmmSchema.safeParse("07:30").success).toBe(true);
		expect(hhmmSchema.safeParse("23:59").success).toBe(true);
		expect(firstMessage(hhmmSchema.safeParse("7:30"))).toMatch(/24 horas/);
		expect(hhmmSchema.safeParse("24:00").success).toBe(false);
	});

	it("valida fechas de calendario", () => {
		expect(isoDateSchema.safeParse("2026-12-16").success).toBe(true);
		expect(isoDateSchema.safeParse("16/12/2026").success).toBe(false);
	});

	it("convierte una hora en minutos del día", () => {
		expect(minutesOfDay("18:45")).toBe(1125);
	});
});

describe("pasos de protocolo", () => {
	const battery = {
		id: "battery",
		text: "¿Los equipos con batería quedan conectados?",
		kind: "yes_no" as const,
		required: true,
		reasonWhenNo: true,
	};

	it("acepta la pregunta de baterías con motivo cuando la respuesta es no", () => {
		const steps = protocolStepsSchema.parse([
			{ id: "dust", text: "Retirar el polvo de superficies altas", kind: "check", required: true },
			battery,
		]);
		expect(steps[0]?.reasonWhenNo).toBe(false);
		expect(steps[1]?.reasonWhenNo).toBe(true);
	});

	it("solo permite pedir motivo en preguntas de sí o no", () => {
		const r = protocolStepsSchema.safeParse([{ ...battery, kind: "check" }]);
		expect(firstMessage(r)).toBe("Solo una pregunta de sí o no puede pedir motivo.");
	});

	it("rechaza protocolos vacíos o con pasos repetidos", () => {
		expect(firstMessage(protocolStepsSchema.safeParse([]))).toBe(
			"El protocolo necesita al menos un paso.",
		);
		expect(firstMessage(protocolStepsSchema.safeParse([battery, battery]))).toBe(
			"Hay pasos repetidos.",
		);
	});
});

describe("textos de la programación", () => {
	it("tiene texto de interfaz para cada tipo de OD y cada origen de lote", () => {
		for (const k of WORK_ORDER_KINDS) expect(WORK_ORDER_KIND_LABELS[k].length).toBeGreaterThan(0);
		expect(BATCH_SOURCE_LABELS.monthly).toBe("Programación mensual");
		expect(MAX_BATCH_WRITE_SHARE_KEY).toBe("scheduling.max_batch_write_share");
	});
});
