import {
	ATP_EXPORT_COLUMNS,
	type AtpExportRow,
	atpCsv,
	exportFileName,
} from "../../../shared/export/atp.ts";
import { api } from "../../lib/api.ts";
import { download, excel } from "../catalog/import/excel.ts";

export interface ExportRange {
	from: string;
	to: string;
	siteId?: string | undefined;
	unitId?: string | undefined;
}

/** Tope del conjunto de datos en el navegador: más allá conviene acotar el rango. */
export const ATP_EXPORT_MAX = 60_000;

function params(range: ExportRange, after?: string) {
	const p = new URLSearchParams({ from: range.from, to: range.to });
	if (range.siteId) p.set("siteId", range.siteId);
	if (range.unitId) p.set("unitId", range.unitId);
	if (after) p.set("after", after);
	return p;
}

/** Trae todas las páginas de 2.000 lecturas (cada página respeta los 10 ms de CPU del Worker). */
export async function fetchAtpRows(
	range: ExportRange,
	onProgress?: (count: number) => void,
): Promise<{ rows: AtpExportRow[]; truncated: boolean }> {
	const rows: AtpExportRow[] = [];
	let after: string | undefined;
	do {
		const page = await api<{ items: AtpExportRow[]; next: string | null }>(
			`/reports/atp-readings?${params(range, after)}`,
		);
		rows.push(...page.items);
		onProgress?.(rows.length);
		after = page.next ?? undefined;
	} while (after && rows.length < ATP_EXPORT_MAX);
	return { rows, truncated: Boolean(after) };
}

export async function downloadAtpCsv(range: ExportRange, rows: readonly AtpExportRow[]) {
	download(
		new Blob([atpCsv(rows)], { type: "text/csv;charset=utf-8" }),
		exportFileName("lecturas-atp", range.from, range.to, "csv"),
	);
}

export async function downloadAtpXlsx(range: ExportRange, rows: readonly AtpExportRow[]) {
	const { Workbook } = await excel();
	const wb = new Workbook();
	wb.creator = "Gestión de Desincrustación";
	wb.created = new Date();
	const sheet = wb.addWorksheet("Lecturas ATP", { views: [{ state: "frozen", ySplit: 1 }] });
	sheet.columns = ATP_EXPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
	const header = sheet.getRow(1);
	header.font = { bold: true, color: { argb: "FFFFFFFF" } };
	header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2340" } };
	header.alignment = { vertical: "middle", wrapText: true };
	header.height = 30;
	for (const r of rows) {
		const values: Record<string, string | number | Date> = {};
		for (const c of ATP_EXPORT_COLUMNS) values[c.key] = c.value(r);
		// Fecha real para que Excel filtre y ordene.
		values.measuredAt = new Date(r.measuredAt);
		const row = sheet.addRow(values);
		row.getCell("measuredAt").numFmt = "dd/mm/yyyy hh:mm";
		row.getCell("rlu").numFmt = "#,##0";
	}
	sheet.autoFilter = {
		from: { row: 1, column: 1 },
		to: { row: 1, column: ATP_EXPORT_COLUMNS.length },
	};
	const buffer = await wb.xlsx.writeBuffer();
	download(
		new Blob([buffer], {
			type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		}),
		exportFileName("lecturas-atp", range.from, range.to, "xlsx"),
	);
}

export interface CertificateItem {
	orderId: string;
	orderCode: string;
	unit: string;
	code: string;
	signedAt: string;
}

/** ZIP de actas: el navegador descarga cada PDF listo y los comprime (ADR 0014: sin cola). */
export async function downloadCertificatesZip(
	range: ExportRange,
	onProgress?: (done: number, total: number) => void,
): Promise<{ count: number; truncated: boolean }> {
	const list = await api<{ items: CertificateItem[]; truncated: boolean }>(
		`/reports/certificates?${params(range)}`,
	);
	if (list.items.length === 0) return { count: 0, truncated: false };
	const { zip } = await import("fflate");
	const files: Record<string, Uint8Array> = {};
	let done = 0;
	for (const item of list.items) {
		const res = await fetch(`/api/v1/handover/orders/${item.orderId}/certificate.pdf`, {
			credentials: "same-origin",
		});
		if (res.ok) files[`acta-${item.orderCode}.pdf`] = new Uint8Array(await res.arrayBuffer());
		onProgress?.(++done, list.items.length);
	}
	const data = await new Promise<Uint8Array>((resolve, reject) =>
		zip(files, { level: 0 }, (err, out) => (err ? reject(err) : resolve(out))),
	);
	download(
		new Blob([data as BlobPart], { type: "application/zip" }),
		exportFileName("actas", range.from, range.to, "zip"),
	);
	return { count: Object.keys(files).length, truncated: list.truncated };
}
