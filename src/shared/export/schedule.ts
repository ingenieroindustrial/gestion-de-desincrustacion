import { formatIsoDay, formatTime } from "../format.ts";
import { isoWeekday } from "../scheduling/recurrence.ts";
import { weekStart } from "../scheduling/calendar.ts";
import { WORK_ORDER_KIND_LABELS, type WorkOrderKind } from "../schemas/scheduling.ts";
import { PRIORITY_LABELS } from "../schemas/work-orders.ts";
import { WORK_ORDER_STATUS_LABELS, type WorkOrderStatus } from "../work-order/states.ts";

/**
 * Exportaciones de la programación (§4.8): filas con columnas estándar, CSV,
 * calendario `.ics` por cuadrilla y agrupaciones para hojas y la vista de ronda.
 * Módulo puro: el navegador arma los archivos (ADR 0014), sin endpoints propios.
 */

/** Tope de órdenes por exportación: dos sedes y un trimestre caben de sobra (ADR 0008). */
export const EXPORT_MAX_ORDERS = 5000;
/** Rango máximo de fechas de una exportación. */
export const EXPORT_MAX_DAYS = 92;

export interface ExportOrder {
	id: string;
	code: string;
	status: WorkOrderStatus;
	kind: WorkOrderKind;
	priority: 1 | 2 | 3;
	scheduledDate: string;
	windowStart: string;
	windowEnd: string;
	notes: string | null;
	assetCode: string;
	assetName: string;
	assetClass: "room" | "equipment";
	unitName: string;
	siteId: string;
	crewName: string | null;
	assigneeName: string | null;
}

export type ExportKey =
	| "code"
	| "date"
	| "weekday"
	| "windowStart"
	| "windowEnd"
	| "site"
	| "unit"
	| "assetCode"
	| "assetName"
	| "assetClass"
	| "kind"
	| "priority"
	| "status"
	| "crew"
	| "assignee"
	| "notes";

export interface ExportColumn {
	key: ExportKey;
	header: string;
	width: number;
}

/**
 * Columnas estándar. Los encabezados de activo, fecha, tipo, horas, prioridad,
 * cuadrilla y notas coinciden con la plantilla de importación: un archivo
 * exportado se puede editar y volver a importar como programación nueva.
 */
export const EXPORT_COLUMNS: ExportColumn[] = [
	{ key: "code", header: "Orden", width: 18 },
	{ key: "date", header: "Fecha", width: 12 },
	{ key: "weekday", header: "Día", width: 11 },
	{ key: "windowStart", header: "Hora de inicio", width: 9 },
	{ key: "windowEnd", header: "Hora de fin", width: 9 },
	{ key: "site", header: "Sede", width: 16 },
	{ key: "unit", header: "Servicio", width: 24 },
	{ key: "assetCode", header: "Código del activo", width: 16 },
	{ key: "assetName", header: "Activo", width: 30 },
	{ key: "assetClass", header: "Clase", width: 12 },
	{ key: "kind", header: "Tipo", width: 18 },
	{ key: "priority", header: "Prioridad", width: 10 },
	{ key: "status", header: "Estado", width: 26 },
	{ key: "crew", header: "Cuadrilla", width: 22 },
	{ key: "assignee", header: "Operario", width: 22 },
	{ key: "notes", header: "Notas", width: 40 },
];

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export type ExportRow = Record<ExportKey, string>;

/** Una fila por orden, con los formatos de la interfaz (dd/mm/aaaa, 24 h en Bogotá). */
export function exportRow(order: ExportOrder, siteNames: ReadonlyMap<string, string>): ExportRow {
	return {
		code: order.code,
		date: formatIsoDay(order.scheduledDate),
		weekday: WEEKDAYS[isoWeekday(order.scheduledDate) - 1] ?? "",
		windowStart: formatTime(order.windowStart),
		windowEnd: formatTime(order.windowEnd),
		site: siteNames.get(order.siteId) ?? "",
		unit: order.unitName,
		assetCode: order.assetCode,
		assetName: order.assetName,
		assetClass: order.assetClass === "room" ? "Habitación" : "Equipo",
		kind: WORK_ORDER_KIND_LABELS[order.kind],
		priority: PRIORITY_LABELS[order.priority],
		status: WORK_ORDER_STATUS_LABELS[order.status],
		crew: order.crewName ?? "",
		assignee: order.assigneeName ?? "",
		notes: order.notes ?? "",
	};
}

/** Orden estable para todo archivo: fecha, hora, servicio y activo. */
export function sortForExport<T extends ExportOrder>(orders: readonly T[]): T[] {
	return [...orders].sort(
		(a, b) =>
			a.scheduledDate.localeCompare(b.scheduledDate) ||
			a.windowStart.localeCompare(b.windowStart) ||
			a.unitName.localeCompare(b.unitName, "es") ||
			a.assetCode.localeCompare(b.assetCode, "es") ||
			a.code.localeCompare(b.code),
	);
}

export function csvCell(value: string): string {
	// Las celdas que empiezan con = + - @ se neutralizan para que Excel no las evalúe.
	const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
	return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * CSV con punto y coma (separador de listas de Excel en español de Colombia),
 * saltos CRLF y marca BOM para que Excel lea las tildes en UTF-8.
 */
export function toCsv(
	rows: readonly ExportRow[],
	columns: readonly ExportColumn[] = EXPORT_COLUMNS,
) {
	const lines = [
		columns.map((c) => csvCell(c.header)).join(";"),
		...rows.map((r) => columns.map((c) => csvCell(r[c.key])).join(";")),
	];
	return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// ── Agrupaciones ────────────────────────────────────────────────────────

export type SheetGrouping = "single" | "week" | "unit";

export interface SheetGroup<T> {
	name: string;
	orders: T[];
}

/** Nombre válido de hoja de Excel: máximo 31 caracteres, sin : \ / ? * [ ] y único. */
export function sheetName(raw: string, taken: Set<string>): string {
	const base =
		raw
			.replace(/[:\\/?*[\]]/g, " ")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 31) || "Hoja";
	let name = base;
	for (let n = 2; taken.has(name.toLowerCase()); n++) {
		const suffix = ` (${n})`;
		name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
	}
	taken.add(name.toLowerCase());
	return name;
}

/** Una hoja, una por semana (lunes a domingo) o una por servicio. */
export function groupSheets<T extends ExportOrder>(
	orders: readonly T[],
	grouping: SheetGrouping,
): SheetGroup<T>[] {
	const sorted = sortForExport(orders);
	if (grouping === "single") return [{ name: "Programación", orders: sorted }];
	const groups = new Map<string, T[]>();
	for (const o of sorted) {
		const key = grouping === "week" ? weekStart(o.scheduledDate) : o.unitName;
		const list = groups.get(key) ?? [];
		list.push(o);
		groups.set(key, list);
	}
	const keys = [...groups.keys()].sort((a, b) => a.localeCompare(b, "es"));
	const taken = new Set<string>();
	return keys.map((key) => ({
		name: sheetName(
			grouping === "week" ? `Semana del ${formatIsoDay(key).slice(0, 5)}` : key,
			taken,
		),
		orders: groups.get(key) ?? [],
	}));
}

export interface RoundUnit<T> {
	unitName: string;
	siteId: string;
	orders: T[];
}

export interface RoundDay<T> {
	date: string;
	units: RoundUnit<T>[];
}

/**
 * Vista de ronda: por día y por servicio, en el orden en que la cuadrilla recorre
 * (hora de inicio y luego código del activo). Las anuladas no salen en la hoja.
 */
export function roundSheets<T extends ExportOrder>(orders: readonly T[]): RoundDay<T>[] {
	const days = new Map<string, Map<string, RoundUnit<T>>>();
	for (const o of sortForExport(orders)) {
		if (o.status === "cancelled") continue;
		const units = days.get(o.scheduledDate) ?? new Map<string, RoundUnit<T>>();
		const key = `${o.siteId}|${o.unitName}`;
		const unit = units.get(key) ?? { unitName: o.unitName, siteId: o.siteId, orders: [] };
		unit.orders.push(o);
		units.set(key, unit);
		days.set(o.scheduledDate, units);
	}
	return [...days.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([date, units]) => ({
			date,
			units: [...units.values()].sort((a, b) => a.unitName.localeCompare(b.unitName, "es")),
		}));
}

// ── Calendario .ics ─────────────────────────────────────────────────────

function icsText(value: string): string {
	return value
		.replaceAll("\\", "\\\\")
		.replaceAll(";", "\\;")
		.replaceAll(",", "\\,")
		.replace(/\r?\n/g, "\\n");
}

/** Pliega líneas a 75 octetos (RFC 5545 §3.1) sin partir caracteres UTF-8. */
export function foldIcsLine(line: string): string {
	const encoder = new TextEncoder();
	const out: string[] = [];
	let current = "";
	let bytes = 0;
	for (const ch of line) {
		const size = encoder.encode(ch).length;
		const limit = out.length === 0 ? 75 : 74; // las continuaciones empiezan con un espacio
		if (bytes + size > limit) {
			out.push(current);
			current = "";
			bytes = 0;
		}
		current += ch;
		bytes += size;
	}
	out.push(current);
	return out.join("\r\n ");
}

const icsStamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/**
 * Calendario de una cuadrilla. Cada orden es un evento con su ventana en UTC y
 * un UID estable: al volver a importar el archivo, el calendario actualiza los
 * eventos en lugar de duplicarlos. Las anuladas salen como canceladas.
 */
export function buildIcs(
	orders: readonly ExportOrder[],
	options: { calendarName: string; now: string; host?: string },
): string {
	const host = options.host ?? "gestion-desincrustacion";
	const lines = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Medical//Gestion de Desincrustacion//ES",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		`X-WR-CALNAME:${icsText(options.calendarName)}`,
		"X-WR-TIMEZONE:America/Bogota",
	];
	for (const o of sortForExport(orders)) {
		const description = [
			`Orden ${o.code}`,
			`${WORK_ORDER_KIND_LABELS[o.kind]} · prioridad ${PRIORITY_LABELS[o.priority].toLowerCase()}`,
			`Estado: ${WORK_ORDER_STATUS_LABELS[o.status]}`,
			o.assigneeName ? `Operario: ${o.assigneeName}` : "Sin operario asignado",
			o.notes ? `Notas: ${o.notes}` : "",
		].filter(Boolean);
		lines.push(
			"BEGIN:VEVENT",
			`UID:${o.id}@${host}`,
			`DTSTAMP:${icsStamp(options.now)}`,
			`DTSTART:${icsStamp(o.windowStart)}`,
			`DTEND:${icsStamp(o.windowEnd)}`,
			`SUMMARY:${icsText(`${o.assetCode} · ${o.assetName}`)}`,
			`LOCATION:${icsText(o.unitName)}`,
			`DESCRIPTION:${icsText(description.join("\n"))}`,
			`STATUS:${o.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
			"TRANSP:OPAQUE",
			"END:VEVENT",
		);
	}
	lines.push("END:VCALENDAR");
	return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

/** Nombre de archivo seguro: `programacion-2027-01-01-a-2027-01-31.xlsx`. */
export function exportFileName(parts: readonly string[], extension: string): string {
	const slug = parts
		.join("-")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
	return `${slug || "programacion"}.${extension}`;
}
