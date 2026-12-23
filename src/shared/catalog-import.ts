import { z } from "zod";
import { ROOM_KIND_LABELS, ROOM_KIND_VALUES } from "./schemas/catalog-input.ts";

/**
 * Importación de áreas desde Excel o CSV (§4.1). El navegador lee el archivo
 * y lo envía por tramos; el servidor resuelve nombres y códigos contra el catálogo.
 */

export const IMPORT_CHUNK_ROWS = 200;
export const IMPORT_MAX_ROWS = 5000;

export type AssetImportKey =
	| "code"
	| "name"
	| "class"
	| "assetType"
	| "site"
	| "unit"
	| "room"
	| "roomKind"
	| "bedCount"
	| "serial"
	| "fixedAssetNumber"
	| "brand"
	| "model"
	| "criticality";

export interface ImportColumn {
	key: AssetImportKey;
	header: string;
	required: boolean;
	hint: string;
	/** Otros encabezados que se aceptan para la misma columna. */
	aliases?: string[];
}

/** Columnas de la plantilla, en orden. */
export const ASSET_IMPORT_COLUMNS: ImportColumn[] = [
	{
		key: "code",
		header: "Código",
		required: true,
		hint: "Único. Si ya existe, la fila actualiza esa área.",
	},
	{ key: "name", header: "Nombre", required: true, hint: "Nombre que verán los operarios." },
	{ key: "class", header: "Clase", required: true, hint: "Espacio o Equipo." },
	{
		key: "assetType",
		header: "Tipo de área",
		required: true,
		hint: "Tal como aparece en Catálogo › Tipos de área.",
		aliases: ["Tipo", "Tipo de activo"],
	},
	{ key: "site", header: "Sede", required: true, hint: "Kennedy o Santa Ana." },
	{
		key: "unit",
		header: "Servicio",
		required: true,
		hint: "Servicio de esa sede.",
		aliases: ["Área", "Servicio / área"],
	},
	{
		key: "room",
		header: "Dentro de (código)",
		required: false,
		hint: "Solo equipos: código del espacio donde está. Puede venir en este mismo archivo.",
		aliases: ["Dentro de", "Habitación (código)", "Habitación", "Código de habitación"],
	},
	{
		key: "roomKind",
		header: "Uso del espacio",
		aliases: ["Tipo de habitación"],
		required: false,
		hint: "Solo espacios: Individual, Compartida, Aislamiento, UCI, Quirófano…",
	},
	{ key: "bedCount", header: "Camas", required: false, hint: "Solo espacios. Número entero." },
	{ key: "serial", header: "Serial", required: false, hint: "Solo equipos." },
	{
		key: "fixedAssetNumber",
		header: "N.º de activo fijo",
		required: false,
		hint: "Opcional.",
		aliases: ["Activo fijo", "No. de activo fijo"],
	},
	{ key: "brand", header: "Marca", required: false, hint: "Opcional." },
	{ key: "model", header: "Modelo", required: false, hint: "Opcional." },
	{ key: "criticality", header: "Criticidad", required: false, hint: "Opcional." },
];

/** Compara textos sin mayúsculas, tildes ni espacios repetidos. */
export function normalizeText(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
}

/** Nombre de sede para comparar: «Sede Kennedy» y «Kennedy» son la misma. */
export function normalizeSite(value: string): string {
	return normalizeText(value).replace(/^sede /, "");
}

export type HeaderMap = Partial<Record<AssetImportKey, number>>;

/** Ubica cada columna por su encabezado. Devuelve las obligatorias que faltan. */
export function mapHeaders(headers: string[]): { map: HeaderMap; missing: string[] } {
	const map: HeaderMap = {};
	const normalized = headers.map((h) => normalizeText(h));
	for (const col of ASSET_IMPORT_COLUMNS) {
		const names = [col.header, ...(col.aliases ?? [])].map(normalizeText);
		const index = normalized.findIndex((h) => names.includes(h));
		if (index >= 0) map[col.key] = index;
	}
	const missing = ASSET_IMPORT_COLUMNS.filter((c) => c.required && map[c.key] === undefined).map(
		(c) => c.header,
	);
	return { map, missing };
}

const CLASS_BY_LABEL: Record<string, "room" | "equipment"> = {
	espacio: "room",
	habitacion: "room",
	room: "room",
	equipo: "equipment",
	equipment: "equipment",
};

const ROOM_KIND_BY_LABEL = new Map<string, (typeof ROOM_KIND_VALUES)[number]>(
	ROOM_KIND_VALUES.flatMap((k) => [
		[normalizeText(ROOM_KIND_LABELS[k]), k],
		[k, k],
	]),
);

const text = z.string().trim().max(200);

/** Fila lista para el servidor: textos tal como vienen del archivo, ya ubicados por columna. */
export const assetImportRowSchema = z.object({
	row: z.number().int().min(2),
	code: text,
	name: text,
	class: z.enum(["room", "equipment"]).nullable(),
	assetType: text,
	site: text,
	unit: text,
	room: text.nullable(),
	roomKind: z.enum(ROOM_KIND_VALUES).nullable(),
	bedCount: z.number().int().nullable(),
	serial: text.nullable(),
	fixedAssetNumber: text.nullable(),
	brand: text.nullable(),
	model: text.nullable(),
	criticality: text.nullable(),
});
export type AssetImportRow = z.infer<typeof assetImportRowSchema>;

export const assetImportRequestSchema = z.object({
	rows: z
		.array(assetImportRowSchema)
		.min(1, "El tramo no tiene filas.")
		.max(IMPORT_CHUNK_ROWS, `Envía máximo ${IMPORT_CHUNK_ROWS} filas por tramo.`),
	/** Habitaciones del mismo archivo que aún no existen (solo al validar). */
	fileRooms: z
		.array(z.object({ code: z.string().max(40), site: z.string().max(120) }))
		.max(IMPORT_MAX_ROWS)
		.default([]),
});
export type AssetImportRequest = z.infer<typeof assetImportRequestSchema>;

export type ImportAction = "create" | "update" | "unchanged" | "error";
export interface ImportRowResult {
	row: number;
	code: string;
	action: ImportAction;
	errors: string[];
}
export interface ImportResult {
	rows: ImportRowResult[];
}

export interface ParsedRow {
	data: AssetImportRow;
	errors: string[];
}

/**
 * Convierte las celdas de una fila (número de fila de Excel, desde 2) en una fila
 * de importación. Los errores de forma se detectan aquí; los de catálogo, en el servidor.
 */
export function parseAssetRow(cells: string[], map: HeaderMap, row: number): ParsedRow {
	const errors: string[] = [];
	const get = (key: AssetImportKey) => {
		const i = map[key];
		return i === undefined ? "" : (cells[i] ?? "").trim();
	};
	const opt = (key: AssetImportKey) => get(key) || null;

	const classRaw = get("class");
	const cls = classRaw ? (CLASS_BY_LABEL[normalizeText(classRaw)] ?? null) : null;
	if (!classRaw) errors.push("Falta la clase (Espacio o Equipo).");
	else if (!cls) errors.push(`La clase «${classRaw}» no es válida: usa Espacio o Equipo.`);

	const kindRaw = get("roomKind");
	const roomKind = kindRaw ? (ROOM_KIND_BY_LABEL.get(normalizeText(kindRaw)) ?? null) : null;
	if (kindRaw && !roomKind) errors.push(`El uso del espacio «${kindRaw}» no existe.`);

	const bedsRaw = get("bedCount");
	let bedCount: number | null = null;
	if (bedsRaw) {
		const n = Number(bedsRaw.replace(",", "."));
		if (!Number.isInteger(n) || n < 0)
			errors.push(`Camas debe ser un número entero; llegó «${bedsRaw}».`);
		else bedCount = n;
	}

	for (const col of ASSET_IMPORT_COLUMNS) {
		if (col.required && col.key !== "class" && !get(col.key))
			errors.push(`Falta ${col.header.toLowerCase()}.`);
	}

	return {
		data: {
			row,
			code: get("code").toUpperCase(),
			name: get("name"),
			class: cls,
			assetType: get("assetType"),
			site: get("site"),
			unit: get("unit"),
			room: opt("room")?.toUpperCase() ?? null,
			roomKind,
			bedCount,
			serial: opt("serial"),
			fixedAssetNumber: opt("fixedAssetNumber"),
			brand: opt("brand"),
			model: opt("model"),
			criticality: opt("criticality"),
		},
		errors,
	};
}

/** Códigos repetidos dentro del archivo: cada repetición después de la primera es un error. */
export function duplicateCodeErrors(rows: AssetImportRow[]): Map<number, string> {
	const first = new Map<string, number>();
	const out = new Map<number, string>();
	for (const r of rows) {
		if (!r.code) continue;
		const seen = first.get(r.code);
		if (seen === undefined) first.set(r.code, r.row);
		else out.set(r.row, `El código ${r.code} ya aparece en la fila ${seen}.`);
	}
	return out;
}

/** Espacios primero: así un equipo puede apuntar a uno del mismo archivo. */
export function importOrder(rows: AssetImportRow[]): AssetImportRow[] {
	return [...rows].sort(
		(a, b) => (a.class === "room" ? 0 : 1) - (b.class === "room" ? 0 : 1) || a.row - b.row,
	);
}

/** Lector de CSV con comillas; acepta coma o punto y coma (Excel en español usa «;»). */
export function parseCsv(input: string): string[][] {
	const textIn = input.replace(/^\uFEFF/, "");
	const firstLine = textIn.split(/\r?\n/, 1)[0] ?? "";
	const delimiter =
		(firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = "";
	let quoted = false;
	for (let i = 0; i < textIn.length; i++) {
		const ch = textIn[i];
		if (quoted) {
			if (ch === '"' && textIn[i + 1] === '"') {
				cell += '"';
				i++;
			} else if (ch === '"') quoted = false;
			else cell += ch;
		} else if (ch === '"') quoted = true;
		else if (ch === delimiter) {
			row.push(cell);
			cell = "";
		} else if (ch === "\n" || ch === "\r") {
			if (ch === "\r" && textIn[i + 1] === "\n") i++;
			row.push(cell);
			rows.push(row);
			row = [];
			cell = "";
		} else cell += ch;
	}
	if (cell !== "" || row.length > 0) {
		row.push(cell);
		rows.push(row);
	}
	return rows.filter((r) => r.some((c) => c.trim() !== ""));
}
