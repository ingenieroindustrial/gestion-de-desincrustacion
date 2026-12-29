import { formatIsoDay } from "../format.ts";
import { csvCell } from "./schedule.ts";

/**
 * Conjunto de datos de luminometría (§4.7): una fila por superficie medida, sin datos
 * personales. El navegador arma el CSV o el Excel a partir de páginas de la API (ADR 0024).
 */
export interface AtpExportRow {
	id: string;
	roundDate: string;
	orderCode: string;
	site: string;
	unit: string;
	assetCode: string;
	asset: string;
	surface: string;
	rlu: number;
	meets: number;
	retestRlu: number | null;
	retestMeets: number | null;
	thirdRlu: number | null;
	thirdMeets: number | null;
	notes: string | null;
}

const meetsText = (v: number | null) => (v === null ? "" : v === 1 ? "Cumple" : "No cumple");

export const ATP_EXPORT_COLUMNS: ReadonlyArray<{
	key: string;
	header: string;
	width: number;
	value: (r: AtpExportRow) => string | number;
}> = [
	{ key: "roundDate", header: "Fecha", width: 12, value: (r) => formatIsoDay(r.roundDate) },
	{ key: "orderCode", header: "Orden", width: 18, value: (r) => r.orderCode },
	{ key: "site", header: "Sede", width: 16, value: (r) => r.site },
	{ key: "unit", header: "Servicio", width: 22, value: (r) => r.unit },
	{ key: "assetCode", header: "Código", width: 14, value: (r) => r.assetCode },
	{ key: "asset", header: "Área", width: 30, value: (r) => r.asset },
	{ key: "surface", header: "Superficie", width: 26, value: (r) => r.surface },
	{ key: "rlu", header: "Valor medido (RLU)", width: 12, value: (r) => r.rlu },
	{ key: "meets", header: "Resultado", width: 12, value: (r) => meetsText(r.meets) },
	{
		key: "retestRlu",
		header: "Segunda medición (RLU)",
		width: 14,
		value: (r) => r.retestRlu ?? "",
	},
	{
		key: "thirdRlu",
		header: "Tercera medición (RLU)",
		width: 14,
		value: (r) => r.thirdRlu ?? "",
	},
	{
		key: "finalMeets",
		header: "Resultado final",
		width: 12,
		value: (r) => meetsText(r.thirdMeets ?? r.retestMeets ?? r.meets),
	},
	{ key: "notes", header: "Observaciones", width: 36, value: (r) => r.notes ?? "" },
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
