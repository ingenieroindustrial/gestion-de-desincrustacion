import {
	EXPORT_COLUMNS,
	type ExportOrder,
	type SheetGrouping,
	exportDates,
	exportRow,
	groupSheets,
} from "../../../../shared/export/schedule.ts";
import { excel } from "../../catalog/import/excel.ts";

const INK = "FF0F2340";
const RULE = "FFD3DBE6";

/**
 * Libro de la programación (§4.8): encabezado fijo, autofiltro, anchos y las fechas
 * como celdas de fecha real.
 */
export async function buildScheduleWorkbook(
	orders: readonly ExportOrder[],
	options: { grouping: SheetGrouping; siteNames: ReadonlyMap<string, string>; title: string },
): Promise<Blob> {
	const { Workbook } = await excel();
	const wb = new Workbook();
	wb.creator = "Gestión de Desincrustación";
	wb.title = options.title;
	wb.created = new Date();
	for (const group of groupSheets(orders, options.grouping)) {
		const sheet = wb.addWorksheet(group.name, {
			views: [{ state: "frozen", ySplit: 1 }],
			pageSetup: {
				orientation: "landscape",
				paperSize: 9,
				fitToPage: true,
				fitToWidth: 1,
				fitToHeight: 0,
			},
		});
		sheet.columns = EXPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
		const header = sheet.getRow(1);
		header.font = { bold: true, color: { argb: "FFFFFFFF" } };
		header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } };
		header.alignment = { vertical: "middle", wrapText: true };
		header.height = 30;
		for (const order of group.orders) {
			const added = sheet.addRow(exportRow(order, options.siteNames));
			// Fechas reales (medianoche UTC) para que Excel las ordene y filtre.
			for (const [key, day] of Object.entries(exportDates(order))) {
				if (!day) continue;
				const cell = added.getCell(key);
				cell.value = new Date(`${day}T00:00:00Z`);
				cell.numFmt = "dd/mm/yyyy";
			}
			added.getCell("notes").alignment = { wrapText: true, vertical: "top" };
			added.eachCell((cell) => {
				cell.border = { bottom: { style: "thin", color: { argb: RULE } } };
			});
		}
		sheet.autoFilter = {
			from: { row: 1, column: 1 },
			to: { row: Math.max(1, group.orders.length + 1), column: EXPORT_COLUMNS.length },
		};
	}
	const buffer = await wb.xlsx.writeBuffer();
	return new Blob([buffer], {
		type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	});
}
