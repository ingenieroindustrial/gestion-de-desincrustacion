import { describe, expect, it } from "vite-plus/test";
import {
	EXPORT_COLUMNS,
	type ExportOrder,
	buildIcs,
	exportFileName,
	exportRow,
	foldIcsLine,
	groupSheets,
	roundSheets,
	sheetName,
	toCsv,
} from "../../../src/shared/export/schedule.ts";

const base: ExportOrder = {
	id: "0190-a",
	code: "DES-2027-000001",
	status: "assigned",
	kind: "scheduled",
	priority: 3,
	scheduledDate: "2027-01-04",
	windowStart: "2027-01-04T12:00:00.000Z",
	windowEnd: "2027-01-04T13:30:00.000Z",
	notes: null,
	assetCode: "HAB-301",
	assetName: "Habitación 301",
	assetClass: "room",
	unitName: "Hospitalización 3",
	siteId: "s1",
	crewName: "Cuadrilla Kennedy",
	assigneeName: "Carlos Rojas",
};
const order = (patch: Partial<ExportOrder>): ExportOrder => ({ ...base, ...patch });
const sites = new Map([["s1", "Sede Kennedy"]]);

describe("filas de exportación", () => {
	it("usa los formatos de la interfaz y la hora de Bogotá", () => {
		const row = exportRow(order({ notes: "Ingreso por derrame" }), sites);
		expect(row).toMatchObject({
			date: "04/01/2027",
			weekday: "lunes",
			windowStart: "07:00",
			windowEnd: "08:30",
			site: "Sede Kennedy",
			assetClass: "Habitación",
			kind: "Programada",
			priority: "Normal",
			status: "Asignada",
			notes: "Ingreso por derrame",
		});
		const eq = exportRow(
			order({ assetClass: "equipment", siteId: "x", crewName: null, assigneeName: null }),
			sites,
		);
		expect(eq).toMatchObject({ assetClass: "Equipo", site: "", crew: "", assignee: "" });
	});

	it("comparte encabezados con la plantilla de importación", () => {
		const headers = EXPORT_COLUMNS.map((c) => c.header);
		for (const h of [
			"Código del activo",
			"Fecha",
			"Tipo",
			"Hora de inicio",
			"Hora de fin",
			"Prioridad",
			"Cuadrilla",
			"Notas",
		]) {
			expect(headers).toContain(h);
		}
	});
});

describe("CSV", () => {
	it("usa punto y coma, CRLF y BOM, y escapa comillas y saltos", () => {
		const csv = toCsv([exportRow(order({ notes: 'Dijo "urgente";\nrevisar' }), sites)]);
		expect(csv.startsWith("\uFEFFOrden;Fecha;")).toBe(true);
		expect(csv.endsWith("\r\n")).toBe(true);
		expect(csv).toContain('"Dijo ""urgente"";\nrevisar"');
	});

	it("neutraliza celdas que Excel interpretaría como fórmulas", () => {
		const csv = toCsv([exportRow(order({ notes: "=HYPERLINK(1)" }), sites)]);
		expect(csv).toContain("'=HYPERLINK(1)");
	});
});

describe("hojas", () => {
	const orders = [
		order({ id: "a", scheduledDate: "2027-01-11", windowStart: "2027-01-11T12:00:00.000Z" }),
		order({ id: "b", unitName: "UCI Adultos" }),
		order({ id: "c", windowStart: "2027-01-04T11:00:00.000Z" }),
	];

	it("una sola hoja en orden de fecha y hora", () => {
		const [sheet] = groupSheets(orders, "single");
		expect(sheet?.orders.map((o) => o.id)).toEqual(["c", "b", "a"]);
	});

	it("una hoja por semana", () => {
		expect(groupSheets(orders, "week").map((g) => [g.name, g.orders.length])).toEqual([
			["Semana del 04 01", 2],
			["Semana del 11 01", 1],
		]);
	});

	it("una hoja por servicio", () => {
		expect(groupSheets(orders, "unit").map((g) => g.name)).toEqual([
			"Hospitalización 3",
			"UCI Adultos",
		]);
	});

	it("los nombres de hoja son válidos y únicos", () => {
		const taken = new Set<string>();
		expect(sheetName("Cirugía: quirófanos / recuperación [norte]", taken)).toBe(
			"Cirugía quirófanos recuperación",
		);
		expect(sheetName("Cirugía quirófanos recuperación", taken)).toBe(
			"Cirugía quirófanos recupera (2)",
		);
		expect(sheetName("   ", taken)).toBe("Hoja");
	});
});

describe("ronda", () => {
	it("agrupa por día y servicio y omite las canceladas", () => {
		const days = roundSheets([
			order({ id: "a", unitName: "UCI Adultos" }),
			order({ id: "b" }),
			order({ id: "c", status: "cancelled" }),
			order({ id: "d", scheduledDate: "2027-01-05", windowStart: "2027-01-05T12:00:00.000Z" }),
		]);
		expect(
			days.map((d) => [d.date, d.units.map((u) => [u.unitName, u.orders.map((o) => o.id)])]),
		).toEqual([
			[
				"2027-01-04",
				[
					["Hospitalización 3", ["b"]],
					["UCI Adultos", ["a"]],
				],
			],
			["2027-01-05", [["Hospitalización 3", ["d"]]]],
		]);
	});
});

describe("calendario .ics", () => {
	const ics = buildIcs(
		[
			order({ notes: "Aislamiento, contacto; revisar\nbaño" }),
			order({ id: "0190-b", status: "cancelled", assigneeName: null }),
		],
		{ calendarName: "Cuadrilla Kennedy", now: "2027-01-01T05:00:00.000Z" },
	);
	const unfolded = ics.replace(/\r\n /g, "");

	it("produce eventos válidos en UTC con UID estable", () => {
		expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
		expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
		expect(unfolded).toContain("UID:0190-a@gestion-desincrustacion");
		expect(unfolded).toContain("DTSTART:20270104T120000Z");
		expect(unfolded).toContain("DTEND:20270104T133000Z");
		expect(unfolded).toContain("DTSTAMP:20270101T050000Z");
		expect(unfolded).toContain("SUMMARY:HAB-301 · Habitación 301");
	});

	it("escapa texto y marca las canceladas", () => {
		expect(unfolded).toContain("Notas: Aislamiento\\, contacto\\; revisar\\nbaño");
		expect(unfolded).toContain("STATUS:CANCELLED");
		expect(unfolded).toContain("Sin operario asignado");
	});

	it("pliega líneas largas sin partir caracteres", () => {
		const line = `DESCRIPTION:${"ñ".repeat(80)}`;
		const folded = foldIcsLine(line);
		const encoder = new TextEncoder();
		for (const part of folded.split("\r\n"))
			expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
		expect(folded.replace(/\r\n /g, "")).toBe(line);
	});
});

describe("nombres de archivo", () => {
	it("quita tildes y símbolos", () => {
		expect(exportFileName(["Programación", "Cuadrilla Santa Ana", "2027-01-01"], "ics")).toBe(
			"programacion-cuadrilla-santa-ana-2027-01-01.ics",
		);
		expect(exportFileName(["—"], "csv")).toBe("programacion.csv");
	});
});
