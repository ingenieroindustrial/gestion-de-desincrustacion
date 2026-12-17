import {
	SCHEDULE_IMPORT_COLUMNS,
	SCHEDULE_IMPORT_MAX_ROWS,
} from "../../../../shared/scheduling/schedule-import.ts";
import { WORK_ORDER_KIND_LABELS } from "../../../../shared/schemas/scheduling.ts";
import { PRIORITY_LABELS } from "../../../../shared/schemas/work-orders.ts";
import { excel } from "../../catalog/import/excel.ts";

export const SCHEDULE_SHEET = "Programación";
const INK = "FF0F2340";

/** Plantilla de programación: encabezados, listas de tipo, prioridad y cuadrilla, e instrucciones. */
export async function buildScheduleTemplate(crews: string[]): Promise<Blob> {
	const { Workbook } = await excel();
	const wb = new Workbook();
	wb.creator = "Gestión de Desincrustación";
	const sheet = wb.addWorksheet(SCHEDULE_SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
	sheet.columns = SCHEDULE_IMPORT_COLUMNS.map((c) => ({
		header: c.header,
		key: c.key,
		width: Math.max(14, c.header.length + 6),
	}));
	const header = sheet.getRow(1);
	header.font = { bold: true, color: { argb: "FFFFFFFF" } };
	header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } };
	SCHEDULE_IMPORT_COLUMNS.forEach((c, i) => {
		header.getCell(i + 1).note = `${c.required ? "Obligatorio. " : ""}${c.hint}`;
	});
	const dateCol = SCHEDULE_IMPORT_COLUMNS.findIndex((c) => c.key === "date") + 1;
	sheet.getColumn(dateCol).numFmt = "dd/mm/yyyy";

	const lists = wb.addWorksheet("Listas");
	const columns: [string, string[]][] = [
		["Tipo", Object.values(WORK_ORDER_KIND_LABELS)],
		["Prioridad", Object.values(PRIORITY_LABELS)],
		["Cuadrilla", crews],
	];
	columns.forEach(([title, values], i) => {
		lists.getColumn(i + 1).width = 28;
		lists.getCell(1, i + 1).value = title;
		lists.getCell(1, i + 1).font = { bold: true };
		values.forEach((v, j) => {
			lists.getCell(j + 2, i + 1).value = v;
		});
	});
	const ref = (i: number, n: number) => {
		const letter = String.fromCharCode(65 + i);
		return `Listas!$${letter}$2:$${letter}$${Math.max(2, n + 1)}`;
	};
	const listFor: Partial<Record<string, string>> = {
		kind: ref(0, columns[0]?.[1].length ?? 0),
		priority: ref(1, columns[1]?.[1].length ?? 0),
		crew: ref(2, crews.length),
	};
	SCHEDULE_IMPORT_COLUMNS.forEach((c, i) => {
		const formula = listFor[c.key];
		if (!formula) return;
		for (let r = 2; r <= 1001; r++)
			sheet.getCell(r, i + 1).dataValidation = {
				type: "list",
				allowBlank: true,
				formulae: [formula],
				showErrorMessage: false,
			};
	});

	const help = wb.addWorksheet("Instrucciones");
	help.getColumn(1).width = 26;
	help.getColumn(2).width = 90;
	help.addRow(["Importación de la programación"]).font = { bold: true, size: 14 };
	help.addRow([
		"Cómo funciona",
		"Una fila por orden de desincrustación. Se revisa cada fila contra el catálogo y nada se crea hasta confirmar. Todas las órdenes aparecen a la vez y el lote se puede deshacer.",
	]);
	help.addRow([
		"Equipos en habitaciones",
		"Un equipo ubicado en una habitación se revisa en la orden de la habitación: no lo programe aparte.",
	]);
	help.addRow(["Máximo", `${SCHEDULE_IMPORT_MAX_ROWS.toLocaleString("es-CO")} filas por archivo.`]);
	help.addRow([
		"Datos de pacientes",
		"No escriba nombres ni documentos de pacientes en las notas.",
	]);
	help.addRow([]);
	help.addRow(["Columna", "Qué escribir"]).font = { bold: true };
	for (const c of SCHEDULE_IMPORT_COLUMNS)
		help.addRow([c.header, `${c.required ? "Obligatorio. " : ""}${c.hint}`]);

	const buffer = await wb.xlsx.writeBuffer();
	return new Blob([buffer], {
		type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	});
}
