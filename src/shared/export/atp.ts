import { BAND_LABELS, type Band } from "../bands/evaluate.ts";
import { formatDateTime } from "../format.ts";
import { csvCell } from "./schedule.ts";

/**
 * Conjunto de datos de luminometría (§4.7): una fila por lectura, sin datos personales.
 * El navegador arma el CSV o el Excel a partir de páginas de la API (ADR 0024).
 */
export interface AtpExportRow {
	id: string;
	measuredAt: string;
	orderCode: string;
	site: string;
	unit: string;
	assetCode: string;
	asset: string;
	assetType: string;
	checkpoint: string;
	surface: "near_patient" | "high_touch" | "environmental";
	attempt: number;
	rlu: number;
	band: Band;
	luminometerModel: string;
	luminometerSerial: string;
	swabLot: string;
	passMax: number;
	cautionMax: number | null;
	thresholdVersion: number;
}

export const SURFACE_LABELS: Record<AtpExportRow["surface"], string> = {
	near_patient: "Cerca del paciente",
	high_touch: "Alto contacto",
	environmental: "Ambiental",
};

export const ATP_EXPORT_COLUMNS: ReadonlyArray<{
	key: string;
	header: string;
	width: number;
	value: (r: AtpExportRow) => string | number;
}> = [
	{
		key: "measuredAt",
		header: "Fecha y hora",
		width: 18,
		value: (r) => formatDateTime(r.measuredAt),
	},
	{ key: "orderCode", header: "Orden", width: 18, value: (r) => r.orderCode },
	{ key: "site", header: "Sede", width: 16, value: (r) => r.site },
	{ key: "unit", header: "Servicio", width: 22, value: (r) => r.unit },
	{ key: "assetCode", header: "Código del activo", width: 14, value: (r) => r.assetCode },
	{ key: "asset", header: "Activo", width: 30, value: (r) => r.asset },
	{ key: "assetType", header: "Tipo de activo", width: 22, value: (r) => r.assetType },
	{ key: "checkpoint", header: "Punto de control", width: 30, value: (r) => r.checkpoint },
	{
		key: "surface",
		header: "Superficie",
		width: 18,
		value: (r) => SURFACE_LABELS[r.surface] ?? r.surface,
	},
	{ key: "attempt", header: "Intento", width: 8, value: (r) => r.attempt },
	{ key: "rlu", header: "RLU", width: 10, value: (r) => r.rlu },
	{ key: "band", header: "Resultado", width: 14, value: (r) => BAND_LABELS[r.band] ?? r.band },
	{ key: "passMax", header: "Conforme hasta (RLU)", width: 12, value: (r) => r.passMax },
	{
		key: "cautionMax",
		header: "Precaución hasta (RLU)",
		width: 12,
		value: (r) => r.cautionMax ?? "",
	},
	{
		key: "thresholdVersion",
		header: "Versión de bandas",
		width: 10,
		value: (r) => r.thresholdVersion,
	},
	{ key: "luminometerModel", header: "Luminómetro", width: 20, value: (r) => r.luminometerModel },
	{
		key: "luminometerSerial",
		header: "Serie del luminómetro",
		width: 16,
		value: (r) => r.luminometerSerial,
	},
	{ key: "swabLot", header: "Lote de hisopos", width: 14, value: (r) => r.swabLot },
];

/** CSV con punto y coma, CRLF y BOM, como la exportación de la programación. */
export function atpCsv(rows: readonly AtpExportRow[]): string {
	const lines = [
		ATP_EXPORT_COLUMNS.map((c) => csvCell(c.header)).join(";"),
		...rows.map((r) => ATP_EXPORT_COLUMNS.map((c) => csvCell(String(c.value(r)))).join(";")),
	];
	return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Nombre de archivo seguro: sin tildes ni espacios. */
export function exportFileName(prefix: string, from: string, to: string, ext: string): string {
	return `${prefix}_${from}_${to}.${ext}`;
}
