import {
	type EquipmentState,
	type RoundContent,
	roundContentSchema,
} from "../../../shared/round/schemas.ts";
import { autoTimes } from "../../../shared/round/hours.ts";
import type { RoundDetail } from "./api.ts";

/** Lo que se escribe en pantalla: textos y elecciones todavía sin validar. */
export interface EquipmentDraft {
	key: string;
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

export const newEquipment = (name = "", serial = ""): EquipmentDraft => ({
	key: nextKey(),
	name,
	serial,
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
	notes: "",
});

export function fromContent(c: RoundContent): RoundDraft {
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
		readings: c.readings.map((r) => ({
			key: nextKey(),
			surface: r.surface,
			rlu: String(r.rlu),
			meets: r.meets,
			retestRlu: r.retestRlu === null ? "" : String(r.retestRlu),
			retestMeets: r.retestMeets,
			notes: r.notes ?? "",
		})),
		batteryConnected: c.batteryConnected,
		batteryReason: c.batteryReason ?? "",
	};
}

/** Una ronda nueva empieza con los equipos del catálogo y las superficies de la visita anterior. */
export function freshDraft(
	detail: Pick<RoundDetail, "suggestions">,
	date: string,
	markedAt: string,
): RoundDraft {
	const { suggestions } = detail;
	return {
		roundDate: date,
		...autoTimes(markedAt, suggestions.minutes ?? 45),
		specificLocation: suggestions.specificLocation,
		equipment: suggestions.equipment.map((e) => newEquipment(e.name, e.serial ?? "")),
		otherNotes: "",
		readings: suggestions.surfaces.map((s) => newReading(s)),
		batteryConnected: null,
		batteryReason: "",
	};
}

const numberOf = (text: string) => (text.trim() === "" ? undefined : Number(text));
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
		equipment: equipment.map(({ key: _k, ...e }) => e),
		otherNotes: draft.otherNotes,
		readings: readings.map((r) => ({
			surface: r.surface,
			rlu: numberOf(r.rlu),
			meets: r.meets ?? undefined,
			retestRlu: r.meets === false ? numberOf(r.retestRlu) : null,
			retestMeets: r.meets === false ? r.retestMeets : null,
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

/** Texto comparable del borrador, sin las claves de fila: dice si hay cambios sin guardar. */
export const fingerprint = (draft: RoundDraft) =>
	JSON.stringify(draft, (name, value: unknown) => (name === "key" ? undefined : value));
