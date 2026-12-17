import { describe, expect, it } from "vite-plus/test";
import {
	DEFAULT_ISSUE_REASONS,
	FIELD_DEFAULTS,
	FIELD_SETTING_KEYS,
	readFieldSettings,
} from "../../../src/shared/field/settings.ts";
import {
	checkCapturedAt,
	equipmentEntryErrors,
	isBlockingState,
} from "../../../src/shared/field/records.ts";
import {
	acceptNonconformitySchema,
	isIdempotencyKey,
	isSha256Hex,
	photoKey,
	registerExecutionSchema,
	reportIssueSchema,
} from "../../../src/shared/field/schemas.ts";
import { type ProjectionBase, projectOrder } from "../../../src/shared/field/optimistic.ts";

const row = (key: string, value: unknown, version = 1) => ({
	key,
	valueJson: JSON.stringify({ value }),
	version,
});

describe("configuración de campo", () => {
	it("usa los valores por defecto si no hay filas", () => {
		expect(readFieldSettings([])).toEqual(FIELD_DEFAULTS);
		expect(FIELD_DEFAULTS.photosRequired).toBe(false);
	});

	it("toma la versión más alta de cada clave, en cualquier orden", () => {
		const s = readFieldSettings([
			row(FIELD_SETTING_KEYS.maxBackdateHours, 8, 2),
			row(FIELD_SETTING_KEYS.maxBackdateHours, 24, 1),
			row(FIELD_SETTING_KEYS.photosRequired, true),
			row(FIELD_SETTING_KEYS.blockingFunctionalStates, []),
			row(FIELD_SETTING_KEYS.issueReasons, [{ code: "x", label: "X" }]),
			row(FIELD_SETTING_KEYS.physicalStates, ["Bien", "Mal"]),
		]);
		expect(s.maxBackdateHours).toBe(8);
		expect(s.photosRequired).toBe(true);
		expect(s.blockingFunctionalStates).toEqual([]);
		expect(s.issueReasons).toEqual([{ code: "x", label: "X" }]);
		expect(s.physicalStates).toEqual(["Bien", "Mal"]);
	});

	it("ignora valores inválidos o JSON roto", () => {
		const s = readFieldSettings([
			row(FIELD_SETTING_KEYS.maxBackdateHours, 0),
			row(FIELD_SETTING_KEYS.photosMaxPerOrder, -1),
			row(FIELD_SETTING_KEYS.issueReasons, []),
			row(FIELD_SETTING_KEYS.functionalStates, ["", "x"]),
			{ key: FIELD_SETTING_KEYS.cautionCountsAsPass, valueJson: "{", version: 1 },
		]);
		expect(s.maxBackdateHours).toBe(FIELD_DEFAULTS.maxBackdateHours);
		expect(s.photosMaxPerOrder).toBe(FIELD_DEFAULTS.photosMaxPerOrder);
		expect(s.issueReasons).toBe(DEFAULT_ISSUE_REASONS);
		expect(s.functionalStates).toEqual(FIELD_DEFAULTS.functionalStates);
		expect(s.cautionCountsAsPass).toBe(true);
	});
});

describe("hora de captura (ALCOA+)", () => {
	const now = "2026-12-17T15:00:00.000Z";
	it("acepta una captura reciente", () => {
		expect(checkCapturedAt("2026-12-17T14:30:00.000Z", now, 12)).toEqual({ ok: true, late: false });
	});
	it("tolera unos minutos de reloj adelantado y rechaza más", () => {
		expect(checkCapturedAt("2026-12-17T15:03:00.000Z", now, 12).ok).toBe(true);
		expect(checkCapturedAt("2026-12-17T15:10:00.000Z", now, 12)).toMatchObject({
			ok: false,
			code: "future_capture",
		});
	});
	it("exige justificación si pasa el máximo de horas", () => {
		expect(checkCapturedAt("2026-12-16T15:00:00.000Z", now, 12)).toMatchObject({
			ok: false,
			code: "backdate_requires_justification",
		});
		expect(checkCapturedAt("2026-12-16T15:00:00.000Z", now, 12, "  ")).toMatchObject({ ok: false });
		expect(checkCapturedAt("2026-12-16T15:00:00.000Z", now, 12, "Sin señal en el sótano")).toEqual({
			ok: true,
			late: true,
		});
	});
});

describe("estado de los equipos", () => {
	const options = {
		physicalStates: ["Bueno", "Malo"],
		functionalStates: ["Funciona", "No funciona"],
	};
	it("reconoce un estado que bloquea sin importar mayúsculas", () => {
		expect(isBlockingState(" no funciona", ["No funciona"])).toBe(true);
		expect(isBlockingState("Funciona", ["No funciona"])).toBe(false);
	});
	it("no reporta errores si todo está completo", () => {
		expect(
			equipmentEntryErrors(
				["a", "b"],
				[
					{ assetId: "a", physicalState: "Bueno", functionalState: "Funciona" },
					{ assetId: "b", physicalState: "Malo", functionalState: "No funciona" },
				],
				options,
			),
		).toEqual({});
	});
	it("señala equipos ajenos, repetidos, faltantes y opciones fuera de la lista", () => {
		const errors = equipmentEntryErrors(
			["a", "b", "c"],
			[
				{ assetId: "a", physicalState: "Raro", functionalState: "Funciona" },
				{ assetId: "a", physicalState: "Bueno", functionalState: "?" },
				{ assetId: "z", physicalState: "Bueno", functionalState: "Funciona" },
			],
			options,
		);
		expect(errors["equipment.0.physicalState"]).toBeDefined();
		expect(errors["equipment.1.assetId"]).toEqual(["El equipo está repetido."]);
		expect(errors["equipment.1.functionalState"]).toBeDefined();
		expect(errors["equipment.2.assetId"]).toEqual(["Este equipo no es de la orden."]);
		expect(errors.equipment).toEqual(["Falta registrar el estado de 2 equipos."]);
		expect(
			equipmentEntryErrors(
				["a", "b"],
				[{ assetId: "a", physicalState: "Bueno", functionalState: "Funciona" }],
				options,
			).equipment,
		).toEqual(["Falta registrar el estado de 1 equipo."]);
	});
});

describe("esquemas de campo", () => {
	it("valida el registro de ejecución", () => {
		expect(
			registerExecutionSchema.safeParse({
				method: "code",
				capturedAt: "2026-12-17T14:00:00.000Z",
				equipment: [],
			}).success,
		).toBe(true);
		expect(
			registerExecutionSchema.safeParse({ method: "otro", capturedAt: "x", equipment: [] }).success,
		).toBe(false);
	});
	it("exige motivo y fecha sugerida en la novedad", () => {
		const r = reportIssueSchema.safeParse({
			reasonCode: "",
			suggestedDate: "18/12/2026",
			capturedAt: "x",
		});
		expect(r.success).toBe(false);
	});
	it("exige una justificación con contenido para aceptar la no conformidad", () => {
		expect(acceptNonconformitySchema.safeParse({ justification: "corta" }).success).toBe(false);
		expect(
			acceptNonconformitySchema.safeParse({ justification: "Necesidad clínica de la cama" })
				.success,
		).toBe(true);
	});
	it("valida claves de idempotencia, hashes y la clave de R2", () => {
		expect(isIdempotencyKey("0193f0b2-7c1a-7000-8000-000000000001")).toBe(true);
		expect(isIdempotencyKey("corta")).toBe(false);
		expect(isIdempotencyKey(null)).toBe(false);
		expect(isSha256Hex("a".repeat(64))).toBe(true);
		expect(isSha256Hex("A".repeat(64))).toBe(false);
		expect(photoKey("wo", "p")).toBe("evidence-wo-p");
		expect(photoKey("wo", "p")).not.toContain("/");
	});
});

describe("proyección de la cola sin conexión", () => {
	const base: ProjectionBase = {
		status: "assigned",
		attempt: 1,
		reworkCount: 0,
		maxReworkAttempts: 2,
		extraAttemptsAuthorized: 0,
		hasUnfitEquipment: false,
	};
	it("sin acciones deja la OD como está", () => {
		expect(projectOrder(base, [])).toEqual({ ...base, conflicts: 0 });
	});
	it("registro, lectura no conforme, relimpieza y lectura conforme", () => {
		const p = projectOrder(base, [
			{ kind: "photo" },
			{ kind: "execution", unfitEquipment: false },
			{ kind: "atp", allConforming: false },
			{ kind: "rework_done" },
			{ kind: "atp", allConforming: true },
		]);
		expect(p).toMatchObject({
			status: "pending_handover",
			attempt: 2,
			reworkCount: 1,
			conflicts: 0,
		});
	});
	it("un equipo que bloquea lleva a NO_APTO y la reverificación lo libera", () => {
		expect(
			projectOrder(base, [
				{ kind: "execution", unfitEquipment: true },
				{ kind: "atp", allConforming: true },
			]).status,
		).toBe("unfit");
		expect(
			projectOrder({ ...base, status: "unfit", hasUnfitEquipment: true }, [
				{ kind: "reverify", allFit: true },
			]).status,
		).toBe("pending_handover");
	});
	it("escala al superar el máximo y cuenta los conflictos", () => {
		const p = projectOrder({ ...base, status: "pending_atp", reworkCount: 2 }, [
			{ kind: "atp", allConforming: false },
			{ kind: "rework_done" },
		]);
		expect(p.status).toBe("escalated");
		expect(p.conflicts).toBe(1);
		expect(projectOrder(base, [{ kind: "issue" }]).status).toBe("not_executed");
	});
});
