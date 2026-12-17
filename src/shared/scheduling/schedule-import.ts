import { z } from "zod";
import { normalizeText } from "../catalog-import.ts";
import { hhmmSchema, isoDateSchema, minutesOfDay } from "../schemas/common.ts";
import {
	WORK_ORDER_KIND_LABELS,
	WORK_ORDER_KINDS,
	type WorkOrderKind,
} from "../schemas/scheduling.ts";
import { PRIORITY_LABELS, PRIORITIES } from "../schemas/work-orders.ts";

/**
 * Importación de la programación desde Excel o CSV (§4.2). El navegador lee el archivo,
 * revisa la forma de cada fila y la envía por tramos de 200; el servidor resuelve los
 * códigos contra el catálogo y la inserta en un lote como un plan (ADR 0019).
 */

export const SCHEDULE_IMPORT_CHUNK_ROWS = 200;
export const SCHEDULE_IMPORT_MAX_ROWS = 5000;

export type ScheduleImportKey =
	| "assetCode"
	| "date"
	| "kind"
	| "windowStart"
	| "windowEnd"
	| "priority"
	| "crew"
	| "notes";

export interface ScheduleImportColumn {
	key: ScheduleImportKey;
	header: string;
	required: boolean;
	hint: string;
	aliases?: string[];
}

export const SCHEDULE_IMPORT_COLUMNS: ScheduleImportColumn[] = [
	{
		key: "assetCode",
		header: "Código del activo",
		required: true,
		hint: "Código de la habitación o del equipo, como aparece en la etiqueta QR.",
		aliases: ["Código", "Activo"],
	},
	{
		key: "date",
		header: "Fecha",
		required: true,
		hint: "dd/mm/aaaa. También se acepta una celda de fecha de Excel.",
	},
	{
		key: "kind",
		header: "Tipo",
		required: false,
		hint: "Programada, Terminal por alta, Aislamiento, Brote o Solicitud. Vacío: Programada.",
	},
	{
		key: "windowStart",
		header: "Hora de inicio",
		required: false,
		hint: "HH:MM en 24 horas. Vacía: la ventana del servicio.",
		aliases: ["Inicio"],
	},
	{
		key: "windowEnd",
		header: "Hora de fin",
		required: false,
		hint: "HH:MM en 24 horas. Si escribe una hora, escriba las dos.",
		aliases: ["Fin"],
	},
	{
		key: "priority",
		header: "Prioridad",
		required: false,
		hint: "Alta, Media o Normal. Vacía: Normal.",
	},
	{
		key: "crew",
		header: "Cuadrilla",
		required: false,
		hint: "Nombre de una cuadrilla de la sede. Vacía: la orden queda sin asignar.",
	},
	{
		key: "notes",
		header: "Notas",
		required: false,
		hint: "Opcional, máximo 500 caracteres. Sin datos de pacientes.",
	},
];

export type ScheduleHeaderMap = Partial<Record<ScheduleImportKey, number>>;

/** Ubica cada columna por su encabezado; devuelve las obligatorias que faltan. */
export function mapScheduleHeaders(headers: string[]): {
	map: ScheduleHeaderMap;
	missing: string[];
} {
	const map: ScheduleHeaderMap = {};
	const normalized = headers.map((h) => normalizeText(h));
	for (const col of SCHEDULE_IMPORT_COLUMNS) {
		const names = [col.header, ...(col.aliases ?? [])].map(normalizeText);
		const index = normalized.findIndex((h) => names.includes(h));
		if (index >= 0) map[col.key] = index;
	}
	const missing = SCHEDULE_IMPORT_COLUMNS.filter((c) => c.required && map[c.key] === undefined).map(
		(c) => c.header,
	);
	return { map, missing };
}

/** `dd/mm/aaaa`, `d/m/aaaa`, `dd-mm-aaaa` o `aaaa-mm-dd` → `aaaa-mm-dd`; `null` si no es una fecha real. */
export function parseDay(value: string): string | null {
	const v = value.trim();
	let y: number;
	let m: number;
	let d: number;
	const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
	const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v);
	if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
	else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
	else return null;
	const date = new Date(Date.UTC(y, m - 1, d));
	if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
		return null;
	return date.toISOString().slice(0, 10);
}

/** `7:00` o `07:00` → `07:00`; `null` si no es una hora válida. */
export function parseHhmm(value: string): string | null {
	const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
	if (!match) return null;
	const hhmm = `${match[1]?.padStart(2, "0")}:${match[2]}`;
	return hhmmSchema.safeParse(hhmm).success ? hhmm : null;
}

const KIND_BY_LABEL = new Map<string, WorkOrderKind>(
	WORK_ORDER_KINDS.flatMap((k) => [
		[normalizeText(WORK_ORDER_KIND_LABELS[k]), k],
		[k, k],
	]),
);
const PRIORITY_BY_LABEL = new Map<string, 1 | 2 | 3>(
	PRIORITIES.flatMap((p) => [
		[normalizeText(PRIORITY_LABELS[p]), p],
		[String(p), p],
	]),
);

export const scheduleImportRowSchema = z.object({
	row: z.number().int().min(2),
	assetCode: z.string().trim().min(1).max(40),
	date: isoDateSchema,
	kind: z.enum(WORK_ORDER_KINDS),
	windowStart: hhmmSchema.nullable(),
	windowEnd: hhmmSchema.nullable(),
	priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
	crew: z.string().trim().max(120).nullable(),
	notes: z.string().trim().max(500).nullable(),
});
export type ScheduleImportRow = z.infer<typeof scheduleImportRowSchema>;

const rowsSchema = z
	.array(scheduleImportRowSchema)
	.min(1, "El tramo no tiene filas.")
	.max(SCHEDULE_IMPORT_CHUNK_ROWS, `Envíe máximo ${SCHEDULE_IMPORT_CHUNK_ROWS} filas por tramo.`);

export const scheduleImportValidateSchema = z.object({
	siteId: z.string({ error: "Elija la sede." }).min(1, "Elija la sede."),
	rows: rowsSchema,
});
export const scheduleImportChunkSchema = z.object({
	index: z
		.number()
		.int()
		.min(0)
		.max(SCHEDULE_IMPORT_MAX_ROWS / SCHEDULE_IMPORT_CHUNK_ROWS),
	rows: rowsSchema,
});

export interface ScheduleRowResult {
	row: number;
	assetCode: string;
	errors: string[];
	/** Datos resueltos para la previsualización. */
	assetName?: string;
	unitName?: string;
	crewName?: string | null;
}

export interface ParsedScheduleRow {
	/** `null` cuando la fila no tiene la forma mínima (código y fecha válidos). */
	data: ScheduleImportRow | null;
	assetCode: string;
	errors: string[];
}

/**
 * Convierte las celdas de una fila (número de fila de Excel, desde 2) en una fila de
 * importación. Los errores de forma se detectan aquí; los de catálogo, en el servidor.
 */
export function parseScheduleRow(
	cells: string[],
	map: ScheduleHeaderMap,
	row: number,
): ParsedScheduleRow {
	const errors: string[] = [];
	const get = (key: ScheduleImportKey) => {
		const i = map[key];
		return i === undefined ? "" : (cells[i] ?? "").trim();
	};
	const assetCode = get("assetCode").toUpperCase();
	if (!assetCode) errors.push("Falta el código del activo.");

	const dateRaw = get("date");
	const date = dateRaw ? parseDay(dateRaw) : null;
	if (!dateRaw) errors.push("Falta la fecha.");
	else if (!date) errors.push(`La fecha «${dateRaw}» no es válida: use dd/mm/aaaa.`);

	const kindRaw = get("kind");
	const kind = kindRaw ? (KIND_BY_LABEL.get(normalizeText(kindRaw)) ?? null) : "scheduled";
	if (!kind)
		errors.push(
			`El tipo «${kindRaw}» no existe: use Programada, Terminal por alta, Aislamiento, Brote o Solicitud.`,
		);

	const priorityRaw = get("priority");
	const priority = priorityRaw ? (PRIORITY_BY_LABEL.get(normalizeText(priorityRaw)) ?? null) : 3;
	if (!priority) errors.push(`La prioridad «${priorityRaw}» no existe: use Alta, Media o Normal.`);

	const startRaw = get("windowStart");
	const endRaw = get("windowEnd");
	const windowStart = startRaw ? parseHhmm(startRaw) : null;
	const windowEnd = endRaw ? parseHhmm(endRaw) : null;
	if (startRaw && !windowStart)
		errors.push(`La hora de inicio «${startRaw}» no es válida: use HH:MM.`);
	if (endRaw && !windowEnd) errors.push(`La hora de fin «${endRaw}» no es válida: use HH:MM.`);
	if (Boolean(startRaw) !== Boolean(endRaw))
		errors.push("Escriba la hora de inicio y la de fin, o ninguna.");
	else if (windowStart && windowEnd && minutesOfDay(windowEnd) <= minutesOfDay(windowStart))
		errors.push("La hora de fin debe ser posterior a la de inicio.");

	const notes = get("notes");
	if (notes.length > 500) errors.push("Las notas tienen más de 500 caracteres.");

	const data =
		assetCode && date && kind && priority
			? {
					row,
					assetCode,
					date,
					kind,
					windowStart,
					windowEnd,
					priority,
					crew: get("crew") || null,
					notes: notes ? notes.slice(0, 500) : null,
				}
			: null;
	return { data, assetCode, errors };
}

/** Un activo con dos órdenes programadas el mismo día dentro del archivo. */
export function duplicateOrderErrors(rows: ScheduleImportRow[]): Map<number, string> {
	const first = new Map<string, number>();
	const out = new Map<number, string>();
	for (const r of rows) {
		if (r.kind !== "scheduled") continue;
		const key = `${r.assetCode}|${r.date}`;
		const seen = first.get(key);
		if (seen === undefined) first.set(key, r.row);
		else
			out.set(
				r.row,
				`El activo ${r.assetCode} ya tiene una orden programada ese día en la fila ${seen}.`,
			);
	}
	return out;
}
