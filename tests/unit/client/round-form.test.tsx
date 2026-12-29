import { describe, expect, it } from "vite-plus/test";
import {
	addEquipment,
	draftMissing,
	errorFields,
	fingerprint,
	freshDraft,
	fromContent,
	missingErrors,
	newEquipment,
	parseDraft,
	removeEquipment,
	type RoundDraft,
	withAreaEquipment,
} from "../../../src/client/routes/round/form-model.ts";

const fresh = () =>
	freshDraft(
		{
			suggestions: {
				equipment: [{ name: "Monitor", serial: "MN-1" }],
				surfaces: ["Baranda", "Manija"],
				minutes: 40,
			},
		},
		"2027-01-15",
		"10:20",
	);

/** Borrador con el equipo revisado y la primera superficie sin cumplir. */
function filled(): RoundDraft {
	const draft = fresh();
	const [equipment] = draft.equipment;
	const [reading] = draft.readings;
	if (!equipment || !reading) throw new Error("borrador vacío");
	Object.assign(equipment, { physicalState: "ok", functionalState: "na" });
	Object.assign(reading, { rlu: "900", meets: false, retestRlu: "40", retestMeets: true });
	return draft;
}

describe("borrador de la ronda", () => {
	it("empieza con los equipos y superficies de la visita anterior", () => {
		const draft = fresh();
		expect(draft.specificLocation).toBe("");
		expect([draft.startTime, draft.endTime]).toEqual(["09:40", "10:20"]);
		expect(draft.equipment.map((e) => [e.name, e.serial])).toEqual([["Monitor", ""]]);
		expect(draft.readings.map((r) => r.surface)).toEqual(["Baranda", "Manija"]);
	});

	it("omite las superficies sin medir y las filas de equipo vacías", () => {
		const draft = filled();
		draft.equipment.push(newEquipment());
		const result = parseDraft(draft);
		expect(result.ok && result.content.equipment).toHaveLength(1);
		expect(result.ok && result.content.readings).toEqual([
			{
				surface: "Baranda",
				rlu: 900,
				meets: false,
				retestRlu: 40,
				retestMeets: true,
				thirdRlu: null,
				thirdMeets: null,
				notes: null,
			},
		]);
		expect(result.ok && result.content.startTime).toBe("09:40");
	});

	it("descarta la segunda medición si la primera pasa a cumplir", () => {
		const draft = filled();
		Object.assign(draft.readings[0] as object, { meets: true });
		const result = parseDraft(draft);
		expect(result.ok && result.content.readings[0]).toMatchObject({
			retestRlu: null,
			retestMeets: null,
		});
	});

	it("la tercera medición solo se guarda si las dos anteriores no cumplen", () => {
		const draft = filled();
		const reading = draft.readings[0] as object;
		Object.assign(reading, {
			retestRlu: "80",
			retestMeets: false,
			thirdRlu: "30",
			thirdMeets: true,
		});
		const three = parseDraft(draft);
		if (!three.ok) throw new Error("inválido");
		expect(three.content.readings[0]).toMatchObject({ thirdRlu: 30, thirdMeets: true });
		expect(fromContent(three.content).readings[0]).toMatchObject({ thirdRlu: "30" });
		Object.assign(reading, { retestRlu: "40", retestMeets: true });
		const two = parseDraft(draft);
		expect(two.ok && two.content.readings[0]).toMatchObject({ thirdRlu: null, thirdMeets: null });
	});

	it("señala el error en la fila correcta aunque haya filas omitidas antes", () => {
		const draft = filled();
		draft.equipment = [newEquipment(), { ...newEquipment(), serial: "BM-7" }];
		const result = parseDraft(draft);
		const key = draft.equipment[1]?.key;
		expect(!result.ok && result.errors[`equipment.${key}.name`]).toBeTruthy();
	});

	it("vuelve de lo guardado sin contar cambios que no existen", () => {
		const result = parseDraft(filled());
		if (!result.ok) throw new Error("inválido");
		const a = fromContent(result.content);
		const b = fromContent(result.content);
		expect(a.equipment[0]?.key).not.toBe(b.equipment[0]?.key);
		expect(fingerprint(a)).toBe(fingerprint(b));
		expect(parseDraft(a)).toEqual(result);
	});
});

describe("equipos asociados al área (ADR 0048)", () => {
	const AREA = ["Bomba de infusión", "Cama"];
	const names = (d: Pick<RoundDraft, "equipment" | "readings">) => ({
		equipment: d.equipment.map((e) => e.name),
		readings: d.readings.map((r) => r.surface),
	});
	const start = () =>
		freshDraft(
			{
				suggestions: {
					equipment: AREA.map((name) => ({ name, serial: null })),
					surfaces: [...AREA, "Baranda"],
					minutes: 40,
					areaEquipment: AREA,
				},
			},
			"2027-01-15",
			"10:20",
		);

	it("otra unidad queda numerada, junto a la primera y también en la luminometría", () => {
		const draft = {
			...start(),
			...addEquipment(start(), "Bomba de infusión", AREA),
		};
		expect(names(draft)).toEqual({
			equipment: ["Bomba de infusión", "Bomba de infusión 2", "Cama"],
			readings: ["Bomba de infusión", "Bomba de infusión 2", "Cama", "Baranda"],
		});
	});

	it("un equipo del día se mide al final; en un área sin grupo no agrega superficie", () => {
		const added = "Ecógrafo";
		expect(names(addEquipment(start(), added, AREA)).readings.at(-1)).toBe("Ecógrafo");
		expect(names(addEquipment(fresh(), added, [])).readings).toEqual(["Baranda", "Manija"]);
	});

	it("al quitar un equipo se va su fila sin medir, pero no una medición tomada", () => {
		const draft = start();
		const [pump, bed] = draft.equipment;
		Object.assign(draft.readings[1] as object, { rlu: "30", meets: true });
		expect(names(removeEquipment(draft, pump?.key ?? "")).readings).toEqual(["Cama", "Baranda"]);
		expect(names(removeEquipment(draft, bed?.key ?? "")).readings).toContain("Cama");
	});

	it("al reabrir, los equipos que faltan por medir conservan su fila", () => {
		const draft = start();
		Object.assign(draft.readings[1] as object, { rlu: "30", meets: true });
		const saved = parseDraft(draft);
		if (!saved.ok) throw new Error("inválido");
		expect(names(fromContent(saved.content, AREA)).readings).toEqual(["Cama", "Bomba de infusión"]);
		expect(names(fromContent(saved.content)).readings).toEqual(["Cama"]);
	});

	it("una ronda guardada antes de asociar los equipos los recibe si no se ha medido nada", () => {
		const suggestions = {
			equipment: AREA.map((name) => ({ name, serial: null })),
			areaEquipment: AREA,
		};
		const old = fromContent(
			{
				roundDate: "2027-01-15",
				startTime: "08:00",
				endTime: null,
				specificLocation: "Cubículo 101",
				equipment: [],
				otherNotes: null,
				readings: [],
				batteryConnected: null,
				batteryReason: null,
			},
			AREA,
		);
		const opened = withAreaEquipment(old, suggestions);
		expect(names(opened)).toEqual({ equipment: AREA, readings: AREA });
		// Lo que ya se quitó o se midió no vuelve.
		const trimmed = { ...opened, ...removeEquipment(opened, opened.equipment[0]?.key ?? "") };
		expect(withAreaEquipment(trimmed, suggestions)).toBe(trimmed);
		const measured = filled();
		expect(withAreaEquipment(measured, suggestions)).toBe(measured);
		expect(withAreaEquipment(old, { equipment: [], areaEquipment: [] })).toBe(old);
	});
});

describe("qué campos faltan", () => {
	it("nombra cada campo con la clave de su fila y marca los dos estados del equipo", () => {
		const draft = { ...fresh(), endTime: "08:00" };
		draft.equipment = [newEquipment(), ...draft.equipment];
		const key = draft.equipment[1]?.key;
		expect(draftMissing(draft)).toEqual([
			{ field: `equipment.${key}.physicalState`, text: "el estado físico y funcional de Monitor" },
			{ field: "batteryConnected", text: "si los equipos con batería quedaron conectados" },
			{ field: "endTime", text: "una hora final posterior a la de inicio" },
		]);
		expect(missingErrors(draft)).toEqual({
			[`equipment.${key}.physicalState`]: "Falta llenar.",
			[`equipment.${key}.functionalState`]: "Falta llenar.",
			batteryConnected: "Falta llenar.",
			endTime: "Debe ser posterior a la hora de inicio.",
		});
	});

	it("dice en qué superficie o equipo está cada error que impide guardar", () => {
		const draft = fresh();
		draft.specificLocation = "x".repeat(121);
		Object.assign(draft.readings[1] as object, { rlu: "30", meets: null });
		const result = parseDraft(draft);
		if (result.ok) throw new Error("debía fallar");
		expect(errorFields(draft, result.errors).map((f) => f.text)).toEqual([
			"El texto es muy largo.",
			"Manija: Indica si cumple.",
		]);
	});
});
