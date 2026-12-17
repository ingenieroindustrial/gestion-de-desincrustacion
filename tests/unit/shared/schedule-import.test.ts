import { describe, expect, it } from "vitest";
import {
	duplicateOrderErrors,
	mapScheduleHeaders,
	parseDay,
	parseHhmm,
	parseScheduleRow,
	scheduleImportValidateSchema,
} from "../../../src/shared/index.ts";

describe("importación de la programación", () => {
	it("ubica las columnas por encabezado y alias", () => {
		const { map, missing } = mapScheduleHeaders(["Codigo", "FECHA", "Cuadrilla", "Inicio", "Fin"]);
		expect(map).toEqual({ assetCode: 0, date: 1, crew: 2, windowStart: 3, windowEnd: 4 });
		expect(missing).toEqual([]);
		expect(mapScheduleHeaders(["Notas"]).missing).toEqual(["Código del activo", "Fecha"]);
	});

	it("lee fechas y horas", () => {
		expect(parseDay("04/01/2027")).toBe("2027-01-04");
		expect(parseDay("4-1-2027")).toBe("2027-01-04");
		expect(parseDay("2027-01-04")).toBe("2027-01-04");
		expect(parseDay("31/02/2027")).toBeNull();
		expect(parseDay("enero 4")).toBeNull();
		expect(parseHhmm("7:00")).toBe("07:00");
		expect(parseHhmm("24:00")).toBeNull();
		expect(parseHhmm("7")).toBeNull();
	});

	const { map } = mapScheduleHeaders([
		"Código del activo",
		"Fecha",
		"Tipo",
		"Hora de inicio",
		"Hora de fin",
		"Prioridad",
		"Cuadrilla",
		"Notas",
	]);

	it("convierte una fila válida con valores por defecto", () => {
		expect(parseScheduleRow(["hab-101", "04/01/2027", "", "", "", "", "", ""], map, 2)).toEqual({
			assetCode: "HAB-101",
			errors: [],
			data: {
				row: 2,
				assetCode: "HAB-101",
				date: "2027-01-04",
				kind: "scheduled",
				windowStart: null,
				windowEnd: null,
				priority: 3,
				crew: null,
				notes: null,
			},
		});
		const full = parseScheduleRow(
			["HAB-1", "2027-01-05", "Terminal por alta", "8:00", "10:30", "Alta", "Día", "Revisar"],
			map,
			3,
		);
		expect(full.data).toMatchObject({
			kind: "terminal",
			windowStart: "08:00",
			windowEnd: "10:30",
			priority: 1,
			crew: "Día",
			notes: "Revisar",
		});
	});

	it("explica cada error de forma", () => {
		const r = parseScheduleRow(
			["", "32/01/2027", "Urgente", "8", "", "Máxima", "", "x".repeat(501)],
			map,
			4,
		);
		expect(r.data).toBeNull();
		expect(r.errors).toEqual([
			"Falta el código del activo.",
			"La fecha «32/01/2027» no es válida: use dd/mm/aaaa.",
			"El tipo «Urgente» no existe: use Programada, Terminal por alta, Aislamiento, Brote o Solicitud.",
			"La prioridad «Máxima» no existe: use Alta, Media o Normal.",
			"La hora de inicio «8» no es válida: use HH:MM.",
			"Escriba la hora de inicio y la de fin, o ninguna.",
			"Las notas tienen más de 500 caracteres.",
		]);
		expect(parseScheduleRow(["A", "", "", "10:00", "09:00", "", "", ""], map, 5).errors).toEqual([
			"Falta la fecha.",
			"La hora de fin debe ser posterior a la de inicio.",
		]);
		expect(parseScheduleRow(["A"], {}, 6).errors).toContain("Falta el código del activo.");
	});

	it("detecta órdenes programadas repetidas en el archivo", () => {
		const base = {
			kind: "scheduled" as const,
			windowStart: null,
			windowEnd: null,
			priority: 3 as const,
			crew: null,
			notes: null,
		};
		const errors = duplicateOrderErrors([
			{ ...base, row: 2, assetCode: "A", date: "2027-01-04" },
			{ ...base, row: 3, assetCode: "A", date: "2027-01-04" },
			{ ...base, row: 4, assetCode: "A", date: "2027-01-04", kind: "terminal" },
			{ ...base, row: 5, assetCode: "A", date: "2027-01-05" },
		]);
		expect([...errors]).toEqual([
			[3, "El activo A ya tiene una orden programada ese día en la fila 2."],
		]);
	});

	it("limita el tramo a 200 filas", () => {
		const row = {
			row: 2,
			assetCode: "A",
			date: "2027-01-04",
			kind: "scheduled",
			windowStart: null,
			windowEnd: null,
			priority: 3,
			crew: null,
			notes: null,
		};
		const r = scheduleImportValidateSchema.safeParse({ siteId: "s", rows: Array(201).fill(row) });
		expect(r.success ? "" : r.error.issues[0]?.message).toBe("Envíe máximo 200 filas por tramo.");
	});
});
