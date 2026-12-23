import { formatIsoDay } from "../format.ts";
import { TEAM_NAME } from "../team.ts";
import { WORK_ORDER_KIND_LABELS, type WorkOrderKind } from "../schemas/scheduling.ts";
import { PRIORITY_LABELS } from "../schemas/work-orders.ts";
import { todayInBogota } from "../work-order/overdue.ts";
import { WORK_ORDER_STATUS_LABELS, type WorkOrderStatus } from "../work-order/states.ts";

/**
 * Exportaciones de la programación (§4.8, ADR 0046): filas con columnas estándar, CSV y grupos
 * por servicio para las hojas y el recorrido.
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
	/** Fecha límite: el cierre, si la orden es de un ciclo. */
	scheduledDate: string;
	notes: string | null;
	assetCode: string;
	assetName: string;
	unitName: string;
	floorName: string;
	siteId: string;
	lastVisit: string | null;
	doneAt: string | null;
	doneByName: string | null;
}

export type ExportKey =
	| "code"
	| "site"
	| "floor"
	| "unit"
	| "areaCode"
	| "areaName"
	| "status"
	| "doneOn"
	| "doneBy"
	| "lastVisit"
	| "due"
	| "kind"
	| "priority"
	| "team"
	| "notes";

export interface ExportColumn {
	key: ExportKey;
	header: string;
	width: number;
}

export const EXPORT_COLUMNS: ExportColumn[] = [
	{ key: "site", header: "Sede", width: 16 },
	{ key: "floor", header: "Piso", width: 12 },
	{ key: "unit", header: "Servicio", width: 24 },
	{ key: "areaCode", header: "Código del área", width: 16 },
	{ key: "areaName", header: "Área", width: 30 },
	{ key: "status", header: "Estado", width: 14 },
	{ key: "doneOn", header: "Realizada el", width: 13 },
	{ key: "doneBy", header: "Marcada por", width: 24 },
	{ key: "lastVisit", header: "Última visita", width: 13 },
	{ key: "due", header: "Fecha límite", width: 13 },
	{ key: "kind", header: "Tipo", width: 18 },
	{ key: "priority", header: "Prioridad", width: 10 },
	{ key: "code", header: "Orden", width: 18 },
	{ key: "team", header: "Equipo", width: 16 },
	{ key: "notes", header: "Notas", width: 40 },
];

export type ExportRow = Record<ExportKey, string>;

const doneDay = (o: ExportOrder) => (o.doneAt ? todayInBogota(new Date(o.doneAt)) : null);
const isoOrEmpty = (day: string | null) => (day ? formatIsoDay(day) : "");

/** Una fila por orden, con los formatos de la interfaz (dd/mm/aaaa). */
export function exportRow(order: ExportOrder, siteNames: ReadonlyMap<string, string>): ExportRow {
	return {
		code: order.code,
		site: siteNames.get(order.siteId) ?? "",
		floor: order.floorName,
		unit: order.unitName,
		areaCode: order.assetCode,
		areaName: order.assetName,
		status: WORK_ORDER_STATUS_LABELS[order.status],
		doneOn: isoOrEmpty(doneDay(order)),
		doneBy: order.doneByName ?? "",
		lastVisit: isoOrEmpty(order.lastVisit),
		due: formatIsoDay(order.scheduledDate),
		kind: WORK_ORDER_KIND_LABELS[order.kind],
		priority: PRIORITY_LABELS[order.priority],
		team: TEAM_NAME,
		notes: order.notes ?? "",
	};
}

/** Las fechas de la fila como días AAAA-MM-DD, para escribirlas como fechas reales en Excel. */
export const exportDates = (order: ExportOrder): Partial<Record<ExportKey, string | null>> => ({
	doneOn: doneDay(order),
	lastVisit: order.lastVisit,
	due: order.scheduledDate,
});

/** Orden estable para todo archivo: servicio y área. */
export function sortForExport<T extends ExportOrder>(orders: readonly T[]): T[] {
	return [...orders].sort(
		(a, b) =>
			a.unitName.localeCompare(b.unitName, "es") ||
			a.assetCode.localeCompare(b.assetCode, "es", { numeric: true }) ||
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

export type SheetGrouping = "single" | "unit";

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

/** Una hoja con todo o una por servicio. */
export function groupSheets<T extends ExportOrder>(
	orders: readonly T[],
	grouping: SheetGrouping,
): SheetGroup<T>[] {
	const sorted = sortForExport(orders);
	if (grouping === "single") return [{ name: "Programación", orders: sorted }];
	const taken = new Set<string>();
	return unitGroups(sorted).map((u) => ({ name: sheetName(u.unitName, taken), orders: u.orders }));
}

export interface UnitGroup<T> {
	unitName: string;
	siteId: string;
	orders: T[];
}

/** Órdenes por servicio y sede, para la lista y las hojas de recorrido. */
export function unitGroups<T extends ExportOrder>(orders: readonly T[]): UnitGroup<T>[] {
	const units = new Map<string, UnitGroup<T>>();
	for (const o of sortForExport(orders)) {
		const key = `${o.siteId}|${o.unitName}`;
		const unit = units.get(key) ?? { unitName: o.unitName, siteId: o.siteId, orders: [] };
		unit.orders.push(o);
		units.set(key, unit);
	}
	return [...units.values()];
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
