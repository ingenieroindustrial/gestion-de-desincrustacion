import {
	type EquipmentState,
	type MissingField,
	type RoundContent,
	roundContentSchema,
	roundMissing,
} from "../../../shared/round/schemas.ts";
import { areaEquipmentOf, nextUnitName } from "../../../shared/round/area-equipment.ts";
import { autoTimes } from "../../../shared/round/hours.ts";
import type { RoundDetail } from "./api.ts";

/** Lo que se escribe en pantalla: textos y elecciones todavía sin validar. */
export interface EquipmentDraft {
	key: string;
	/** De qué opción de la lista salió, para no ofrecerla otra vez. No se guarda en la ronda. */
	source?: string;
	name: string;
	serial: string;
	physicalState: EquipmentState | null;
	functionalState: EquipmentState | null;
	reportNumber: string;
	notes: string;
}
export interface ReadingDraft {
	key: string;
	surface: string;
	rlu: string;
	meets: boolean | null;
	retestRlu: string;
	retestMeets: boolean | null;
	thirdRlu: string;
	thirdMeets: boolean | null;
	notes: string;
}
export interface RoundDraft {
	roundDate: string;
	startTime: string;
	endTime: string;
	specificLocation: string;
	equipment: EquipmentDraft[];
	otherNotes: string;
	readings: ReadingDraft[];
	batteryConnected: boolean | null;
	batteryReason: string;
}

let counter = 0;
const nextKey = () => `f${++counter}`;

/** El SN / Activo siempre empieza en blanco: lo escribe quien hace la ronda. */
export const newEquipment = (name = ""): EquipmentDraft => ({
	key: nextKey(),
	name,
	serial: "",
	physicalState: null,
	functionalState: null,
	reportNumber: "",
	notes: "",
});
export const newReading = (surface = ""): ReadingDraft => ({
	key: nextKey(),
	surface,
	rlu: "",
	meets: null,
	retestRlu: "",
	retestMeets: null,
	thirdRlu: "",
	thirdMeets: null,
	notes: "",
});

/**
 * Lo guardado, de vuelta en el formulario. En un área con equipos asociados, cada equipo sin medir
 * vuelve a mostrar su fila de luminometría (ADR 0048).
 */
export function fromContent(c: RoundContent, areaEquipment: readonly string[] = []): RoundDraft {
	const measured = new Set(c.readings.map((r) => r.surface));
	const unmeasured =
		areaEquipment.length === 0
			? []
			: [...new Set(c.equipment.map((e) => e.name))].filter((name) => !measured.has(name));
	return {
		roundDate: c.roundDate,
		startTime: c.startTime ?? "",
		endTime: c.endTime ?? "",
		specificLocation: c.specificLocation,
		equipment: c.equipment.map((e) => ({
			key: nextKey(),
			name: e.name,
			serial: e.serial ?? "",
			physicalState: e.physicalState,
			functionalState: e.functionalState,
			reportNumber: e.reportNumber ?? "",
			notes: e.notes ?? "",
		})),
		otherNotes: c.otherNotes ?? "",
		readings: [
			...c.readings.map((r) => ({
				key: nextKey(),
				surface: r.surface,
				rlu: String(r.rlu),
				meets: r.meets,
				retestRlu: r.retestRlu === null ? "" : String(r.retestRlu),
				retestMeets: r.retestMeets,
				// Una ronda guardada en el dispositivo antes de este campo no lo trae.
				thirdRlu: typeof r.thirdRlu === "number" ? String(r.thirdRlu) : "",
				thirdMeets: r.thirdMeets ?? null,
				notes: r.notes ?? "",
			})),
			...unmeasured.map((name) => newReading(name)),
		],
		batteryConnected: c.batteryConnected,
		batteryReason: c.batteryReason ?? "",
	};
}

/**
 * Una ronda nueva empieza con los equipos del catálogo y las superficies de la visita anterior. La
 * ubicación específica y el SN / Activo quedan en blanco para escribirlos en cada ronda.
 */
export function freshDraft(
	detail: Pick<RoundDetail, "suggestions">,
	date: string,
	markedAt: string,
): RoundDraft {
	const { suggestions } = detail;
	return {
		roundDate: date,
		...autoTimes(markedAt, suggestions.minutes ?? 45),
		specificLocation: "",
		equipment: suggestions.equipment.map((e) => newEquipment(e.name)),
		otherNotes: "",
		readings: suggestions.surfaces.map((s) => newReading(s)),
		batteryConnected: null,
		batteryReason: "",
	};
}

/**
 * Una ronda empezada antes de asociar equipos al área los recibe al abrirla. Solo si aún no se ha
 * medido nada ni tiene equipos del grupo: lo que alguien ya llenó o quitó no se toca.
 */
export function withAreaEquipment(
	draft: RoundDraft,
	{
		equipment,
		areaEquipment = [],
	}: Pick<RoundDetail["suggestions"], "equipment" | "areaEquipment">,
): RoundDraft {
	const started =
		draft.readings.some((r) => !notMeasured(r)) ||
		draft.equipment.some((e) => areaEquipmentOf(e.name, areaEquipment) !== null);
	if (areaEquipment.length === 0 || started) return draft;
	return equipment
		.filter((e) => !draft.equipment.some((d) => d.name === e.name))
		.reduce<RoundDraft>(
			(d, e) => ({
				...d,
				...addEquipment(d, e.name, areaEquipment),
			}),
			draft,
		);
}

/** Pone una fila después de la última del mismo equipo; si no hay, al final. */
function insertAfter<T>(rows: readonly T[], row: T, same: (row: T) => boolean): T[] {
	const last = rows.findLastIndex(same);
	return last < 0 ? [...rows, row] : [...rows.slice(0, last + 1), row, ...rows.slice(last + 1)];
}

/**
 * Agrega un equipo. En un área con equipos asociados queda también en la luminometría. Otra unidad del
 * mismo equipo lleva número: «Bomba de infusión 2».
 */
export function addEquipment(
	draft: RoundDraft,
	added: string,
	areaEquipment: readonly string[],
	source?: string,
): Pick<RoundDraft, "equipment" | "readings"> {
	const base = areaEquipmentOf(added, areaEquipment) ?? added;
	const name = nextUnitName(
		base,
		draft.equipment.map((e) => e.name),
	);
	const same = (text: string) => areaEquipmentOf(text, [base]) !== null;
	const hasReading = draft.readings.some((r) => r.surface === name);
	return {
		equipment: insertAfter(
			draft.equipment,
			{ ...newEquipment(name), ...(source && { source }) },
			(e) => same(e.name),
		),
		readings:
			areaEquipment.length === 0 || hasReading
				? draft.readings
				: insertAfter(draft.readings, newReading(name), (r) => same(r.surface)),
	};
}

/** Quita un equipo y su fila de luminometría, si no se alcanzó a medir. */
export function removeEquipment(
	draft: RoundDraft,
	key: string,
): Pick<RoundDraft, "equipment" | "readings"> {
	const removed = draft.equipment.find((e) => e.key === key);
	const equipment = draft.equipment.filter((e) => e.key !== key);
	const stays = equipment.some((e) => e.name === removed?.name);
	return {
		equipment,
		readings: draft.readings.filter((r) => stays || r.surface !== removed?.name || !notMeasured(r)),
	};
}

/** La tercera medición solo existe si las dos anteriores no cumplieron. */
export const needsThird = (r: Pick<ReadingDraft, "meets" | "retestMeets">) =>
	r.meets === false && r.retestMeets === false;
const numberOf = (text = "") => (text.trim() === "" ? undefined : Number(text));
const blankEquipment = (e: EquipmentDraft) =>
	!e.name.trim() && !e.serial.trim() && !e.physicalState && !e.functionalState;
/** Una superficie sugerida que no se midió no entra en la ronda. */
export const notMeasured = (r: ReadingDraft) =>
	r.rlu.trim() === "" && r.meets === null && !r.notes.trim();

export type DraftErrors = Record<string, string>;

/** Valida el borrador. Los errores van por campo: `equipment.<key>.name`. */
export function parseDraft(
	draft: RoundDraft,
): { ok: true; content: RoundContent } | { ok: false; errors: DraftErrors } {
	const equipment = draft.equipment.filter((e) => !blankEquipment(e));
	const readings = draft.readings.filter((r) => !notMeasured(r));
	const result = roundContentSchema.safeParse({
		roundDate: draft.roundDate,
		startTime: draft.startTime || null,
		endTime: draft.endTime || null,
		specificLocation: draft.specificLocation,
		equipment: equipment.map(({ key: _k, source: _s, ...e }) => e),
		otherNotes: draft.otherNotes,
		readings: readings.map((r) => ({
			surface: r.surface,
			rlu: numberOf(r.rlu),
			meets: r.meets ?? undefined,
			retestRlu: r.meets === false ? numberOf(r.retestRlu) : null,
			retestMeets: r.meets === false ? r.retestMeets : null,
			thirdRlu: needsThird(r) ? numberOf(r.thirdRlu) : null,
			thirdMeets: needsThird(r) ? r.thirdMeets : null,
			notes: r.notes,
		})),
		batteryConnected: draft.batteryConnected,
		batteryReason: draft.batteryConnected === false ? draft.batteryReason : null,
	});
	if (result.success) return { ok: true, content: result.data };
	const errors: DraftErrors = {};
	for (const issue of result.error.issues) {
		const [root, index, ...rest] = issue.path;
		const row =
			typeof index === "number"
				? (root === "equipment" ? equipment : root === "readings" ? readings : [])[index]
				: undefined;
		const path = row ? [root, row.key, ...rest] : issue.path;
		errors[path.join(".")] ??= issue.message;
	}
	return { ok: false, errors };
}

/** Lo que falta para firmar según lo escrito, guardado o no, con la clave de cada fila. */
export function draftMissing(draft: RoundDraft): MissingField[] {
	const equipment = draft.equipment.filter((e) => !blankEquipment(e));
	return roundMissing({ ...draft, equipment }).map((m) => {
		const [root, index, ...rest] = m.field.split(".");
		const row = root === "equipment" ? equipment[Number(index)] : undefined;
		return row ? { ...m, field: [root, row.key, ...rest].join(".") } : m;
	});
}

/** Los campos que faltan para firmar, para marcarlos en rojo en el formulario. */
export function missingErrors(draft: RoundDraft): DraftErrors {
	const errors: DraftErrors = {};
	for (const { field } of draftMissing(draft)) {
		const [root, key] = field.split(".");
		const row = root === "equipment" ? draft.equipment.find((e) => e.key === key) : undefined;
		if (row) {
			if (row.physicalState === null)
				errors[`equipment.${row.key}.physicalState`] = "Falta llenar.";
			if (row.functionalState === null)
				errors[`equipment.${row.key}.functionalState`] = "Falta llenar.";
		} else
			errors[field] =
				field === "endTime" && draft.endTime
					? "Debe ser posterior a la hora de inicio."
					: "Falta llenar.";
	}
	return errors;
}

/** Los errores que impidieron guardar, con el nombre del equipo o la superficie de cada uno. */
export function errorFields(draft: RoundDraft, errors: DraftErrors): MissingField[] {
	const rowName = (root: string | undefined, key: string | undefined) => {
		if (root === "equipment") {
			const i = draft.equipment.findIndex((e) => e.key === key);
			return draft.equipment[i]?.name.trim() || `Equipo ${i + 1}`;
		}
		if (root === "readings") {
			const i = draft.readings.findIndex((r) => r.key === key);
			return draft.readings[i]?.surface.trim() || `Superficie ${i + 1}`;
		}
		return null;
	};
	return Object.entries(errors).map(([field, message]) => {
		const [root, key] = field.split(".");
		const name = rowName(root, key);
		return { field, text: name ? `${name}: ${message}` : message };
	});
}

/** Texto comparable del borrador, sin las claves de fila: dice si hay cambios sin guardar. */
export const fingerprint = (draft: RoundDraft) =>
	JSON.stringify(draft, (name, value: unknown) =>
		name === "key" || name === "source" ? undefined : value,
	);
