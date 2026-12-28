import {
	ASSET_IMPORT_COLUMNS,
	normalizeText,
	parseCsv,
} from "../../../../shared/catalog-import.ts";
import { ROOM_KIND_LABELS } from "../../../../shared/schemas/catalog-input.ts";

/** ExcelJS pesa cerca de 1 MB: se carga solo en esta pantalla de escritorio. */
export async function excel() {
	const mod = await import("exceljs");
	return (mod as unknown as { default?: typeof mod }).default ?? mod;
}

export interface TemplateLists {
	roomTypes: string[];
	equipmentTypes: string[];
	sites: { name: string; units: string[] }[];
}

const INK = "FF0F2340";
const SUNK = "FFEDF1F6";

/** Plantilla con encabezados, listas desplegables e instrucciones. */
export async function buildTemplate(lists: TemplateLists): Promise<Blob> {
	const { Workbook } = await excel();
	const wb = new Workbook();
	wb.creator = "Gestión de Desincrustación";
	const sheet = wb.addWorksheet("Áreas", { views: [{ state: "frozen", ySplit: 1 }] });
	sheet.columns = ASSET_IMPORT_COLUMNS.map((c) => ({
		header: c.required ? `${c.header}` : c.header,
		key: c.key,
		width: Math.max(14, c.header.length + 6),
	}));
	const header = sheet.getRow(1);
	header.font = { bold: true, color: { argb: "FFFFFFFF" } };
	header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } };
	ASSET_IMPORT_COLUMNS.forEach((c, i) => {
		header.getCell(i + 1).note = `${c.required ? "Obligatorio. " : ""}${c.hint}`;
	});

	// Listas en una hoja aparte para las validaciones de datos.
	const listSheet = wb.addWorksheet("Listas");
	const columns: [string, string[]][] = [
		["Clase", ["Espacio", "Equipo"]],
		["Tipos de área", [...lists.roomTypes, ...lists.equipmentTypes]],
		["Sedes", lists.sites.map((s) => s.name)],
		[
			"Servicios",
			[...new Set(lists.sites.flatMap((s) => s.units))].sort((a, b) => a.localeCompare(b, "es")),
		],
		["Uso del espacio", Object.values(ROOM_KIND_LABELS)],
	];
	columns.forEach(([title, values], i) => {
		const col = listSheet.getColumn(i + 1);
		col.width = 32;
		listSheet.getCell(1, i + 1).value = title;
		listSheet.getCell(1, i + 1).font = { bold: true };
		values.forEach((v, j) => {
			listSheet.getCell(j + 2, i + 1).value = v;
		});
	});
	const ref = (i: number, n: number) => {
		const letter = String.fromCharCode(65 + i);
		return `Listas!$${letter}$2:$${letter}$${Math.max(2, n + 1)}`;
	};
	const listFor: Partial<Record<string, string>> = {
		class: ref(0, 2),
		assetType: ref(1, columns[1]?.[1].length ?? 0),
		site: ref(2, lists.sites.length),
		unit: ref(3, columns[3]?.[1].length ?? 0),
		roomKind: ref(4, columns[4]?.[1].length ?? 0),
	};
	ASSET_IMPORT_COLUMNS.forEach((c, i) => {
		const formula = listFor[c.key];
		if (!formula) return;
		for (let r = 2; r <= 1001; r++) {
			sheet.getCell(r, i + 1).dataValidation = {
				type: "list",
				allowBlank: !c.required,
				formulae: [formula],
				showErrorMessage: false,
			};
		}
	});

	const help = wb.addWorksheet("Instrucciones");
	help.getColumn(1).width = 26;
	help.getColumn(2).width = 90;
	help.addRow(["Importación de áreas"]).font = { bold: true, size: 14 };
	help.addRow([
		"Cómo funciona",
		"Una fila por área. Si el código ya existe, la fila actualiza esa área; si no, la crea. Nada se borra.",
	]);
	help.addRow([
		"Equipos dentro de un espacio",
		"Escribe el código del espacio en la columna «Dentro de (código)». El espacio puede venir en este mismo archivo.",
	]);
	help.addRow(["Máximo", "5.000 filas por archivo."]);
	help.addRow([]);
	help.addRow(["Columna", "Qué escribir"]).font = { bold: true };
	for (const c of ASSET_IMPORT_COLUMNS)
		help.addRow([c.header, `${c.required ? "Obligatorio. " : ""}${c.hint}`]);
	help.getRow(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SUNK } };

	const buffer = await wb.xlsx.writeBuffer();
	return new Blob([buffer], {
		type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	});
}

/** Texto de una celda; las fechas de Excel (medianoche UTC) salen como dd/mm/aaaa. */
function cellText(value: unknown, text: string): string {
	if (value instanceof Date) {
		const iso = value.toISOString();
		return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
	}
	return text.trim();
}

/** Lee una hoja (o la primera) de un .xlsx, o un .csv, como filas de texto. */
export async function readRows(file: File, sheetName = "Áreas"): Promise<string[][]> {
	if (/\.csv$/i.test(file.name) || file.type === "text/csv") return parseCsv(await file.text());
	const { Workbook } = await excel();
	const wb = new Workbook();
	await wb.xlsx.load(await file.arrayBuffer());
	const sheet =
		wb.worksheets.find((s) => normalizeText(s.name) === normalizeText(sheetName)) ??
		wb.worksheets[0];
	if (!sheet) return [];
	const width = sheet.columnCount;
	const rows: string[][] = [];
	sheet.eachRow({ includeEmpty: true }, (row) => {
		const cells: string[] = [];
		for (let i = 1; i <= width; i++) {
			const cell = row.getCell(i);
			cells.push(cellText(cell.value, cell.text));
		}
		rows.push(cells);
	});
	// Se quitan las filas vacías del final, que Excel deja por las validaciones.
	while (rows.length > 0 && rows.at(-1)?.every((c) => c === "")) rows.pop();
	return rows;
}

export function download(blob: Blob, name: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
