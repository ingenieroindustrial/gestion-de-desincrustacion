import { describe, expect, it } from "vite-plus/test";
import {
	EXPORT_COLUMNS,
	type ExportOrder,
	exportDates,
	exportFileName,
	exportRow,
	groupSheets,
	sheetName,
	toCsv,
	unitGroups,
} from "../../../src/shared/export/schedule.ts";

const base: ExportOrder = {
	id: "0190-a",
	code: "DES-2027-000001",
	status: "scheduled",
	kind: "scheduled",
	priority: 3,
	scheduledDate: "2027-01-04",
	notes: null,
	assetCode: "HAB-301",
	assetName: "Habitación 301",
	unitName: "Hospitalización 3",
	floorName: "Piso 3",
	lastVisit: "2026-11-20",
	doneAt: null,
	doneByName: null,
	siteId: "s1",
};
const order = (patch: Partial<ExportOrder>): ExportOrder => ({ ...base, ...patch });
const sites = new Map([["s1", "Sede Kennedy"]]);

describe("filas de exportación", () => {
	it("usa los formatos de la interfaz y la hora de Bogotá", () => {
		expect(exportRow(order({ notes: "Ingreso por derrame" }), sites)).toMatchObject({
			due: "04/01/2027",
			lastVisit: "20/11/2026",
			doneOn: "",
			doneBy: "",
			site: "Sede Kennedy",
			floor: "Piso 3",
			areaCode: "HAB-301",
			kind: "Programada",
			priority: "Normal",
			status: "Pendiente",
			team: "GRUPO ELITE",
			notes: "Ingreso por derrame",
		});
	});

	it("una realizada lleva su día en Bogotá y quién la marcó", () => {
		const done = order({
			status: "done",
			doneAt: "2027-01-03T02:00:00.000Z",
			doneByName: "Ana Ruiz",
			siteId: "x",
			lastVisit: null,
		});
		expect(exportRow(done, sites)).toMatchObject({
			doneOn: "02/01/2027",
			doneBy: "Ana Ruiz",
			site: "",
			lastVisit: "",
			notes: "",
		});
		expect(exportDates(done)).toEqual({ doneOn: "2027-01-02", lastVisit: null, due: "2027-01-04" });
	});

	it("cada columna sale de la fila", () => {
		const row = exportRow(order({}), sites);
		expect(EXPORT_COLUMNS.map((c) => c.key).sort()).toEqual(Object.keys(row).sort());
	});
});

describe("CSV", () => {
	it("usa punto y coma, CRLF y BOM, y escapa comillas y saltos", () => {
		const csv = toCsv([exportRow(order({ notes: 'Dijo "urgente";\nrevisar' }), sites)]);
		expect(csv.startsWith("\uFEFFSede;Piso;Servicio;")).toBe(true);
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
		order({ id: "a", unitName: "UCI Adultos" }),
		order({ id: "b", assetCode: "HAB-1001" }),
		order({ id: "c" }),
	];

	it("una sola hoja por servicio y área", () => {
		const [sheet] = groupSheets(orders, "single");
		expect(sheet?.orders.map((o) => o.id)).toEqual(["c", "b", "a"]);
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

describe("recorrido", () => {
	it("no junta dos sedes con el mismo servicio", () => {
		const groups = unitGroups([
			order({ id: "a", unitName: "UCI Adultos" }),
			order({ id: "b" }),
			order({ id: "c", siteId: "s2", assetCode: "SA-1" }),
		]);
		expect(groups.map((u) => [u.siteId, u.unitName, u.orders.map((o) => o.id)])).toEqual([
			["s1", "Hospitalización 3", ["b"]],
			["s2", "Hospitalización 3", ["c"]],
			["s1", "UCI Adultos", ["a"]],
		]);
	});
});

describe("nombres de archivo", () => {
	it("quita tildes y símbolos", () => {
		expect(exportFileName(["Programación", "Cuadrilla Santa Ana", "2027-01-01"], "xlsx")).toBe(
			"programacion-cuadrilla-santa-ana-2027-01-01.xlsx",
		);
		expect(exportFileName(["—"], "csv")).toBe("programacion.csv");
	});
});
