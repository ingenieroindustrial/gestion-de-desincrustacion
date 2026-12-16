import { describe, expect, it } from "vite-plus/test";
import {
	SCHEDULING_SETTING_KEYS,
	equipmentStateOptionsSchema,
	protocolStepsSchema,
} from "../../../src/shared/schemas/catalog.ts";
import {
	hhmmSchema,
	isoDateSchema,
	minutesOfDay,
	parseWorkDays,
	timeWindowSchema,
	workDaysSchema,
} from "../../../src/shared/schemas/common.ts";
import {
	BATCH_SOURCE_LABELS,
	WORK_ORDER_KINDS,
	WORK_ORDER_KIND_LABELS,
	planSelectionSchema,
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

	it("valida y convierte los días de trabajo", () => {
		expect(workDaysSchema.safeParse("1,2,3,4,5,6").success).toBe(true);
		expect(workDaysSchema.safeParse("0,8").success).toBe(false);
		expect(firstMessage(workDaysSchema.safeParse("1,1"))).toBe("Hay días repetidos.");
		expect(parseWorkDays("1,3,7")).toEqual([1, 3, 7]);
	});

	it("exige que la ventana termine después de empezar", () => {
		expect(minutesOfDay("18:45")).toBe(1125);
		expect(timeWindowSchema.safeParse({ start: "07:00", end: "19:00" }).success).toBe(true);
		const r = timeWindowSchema.safeParse({ start: "19:00", end: "07:00" });
		expect(firstMessage(r)).toBe("La hora de fin debe ser posterior a la de inicio.");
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

describe("opciones de estado de los equipos", () => {
	it("pide al menos dos opciones distintas", () => {
		expect(equipmentStateOptionsSchema.safeParse(["Bueno", "Regular", "Malo"]).success).toBe(true);
		expect(equipmentStateOptionsSchema.safeParse(["Bueno"]).success).toBe(false);
		expect(firstMessage(equipmentStateOptionsSchema.safeParse(["Bueno", "bueno"]))).toBe(
			"Hay opciones repetidas.",
		);
	});

	it("expone las claves de configuración de la Fase 1", () => {
		expect(SCHEDULING_SETTING_KEYS.maxBatchWriteShare).toBe("scheduling.max_batch_write_share");
	});
});

describe("selección de activos de un plan", () => {
	it("acepta un criterio y completa los demás vacíos", () => {
		expect(planSelectionSchema.parse({ unitIds: ["u1"] })).toEqual({
			classes: [],
			unitIds: ["u1"],
			assetTypeIds: [],
			riskLevels: [],
			assetIds: [],
		});
	});

	it("exige al menos un criterio", () => {
		expect(firstMessage(planSelectionSchema.safeParse({}))).toBe(
			"Elija al menos un criterio para seleccionar los activos.",
		);
	});

	it("tiene texto de interfaz para cada tipo de OD y cada origen de lote", () => {
		for (const k of WORK_ORDER_KINDS) expect(WORK_ORDER_KIND_LABELS[k].length).toBeGreaterThan(0);
		expect(BATCH_SOURCE_LABELS.plan).toBe("Plan masivo");
	});
});
