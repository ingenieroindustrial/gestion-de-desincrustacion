import { describe, expect, it } from "vite-plus/test";
import {
	ASSET_IMPORT_COLUMNS,
	duplicateCodeErrors,
	importOrder,
	mapHeaders,
	normalizeSite,
	normalizeText,
	parseAssetRow,
	parseCsv,
} from "../../../src/shared/catalog-import.ts";

const headers = ASSET_IMPORT_COLUMNS.map((c) => c.header);

describe("importación de activos: lectura", () => {
	it("normaliza textos y sedes", () => {
		expect(normalizeText("  Habitación   Individual ")).toBe("habitacion individual");
		expect(normalizeSite("Sede Santa Ana")).toBe("santa ana");
		expect(normalizeSite("SANTA ANA")).toBe("santa ana");
	});

	it("ubica columnas por encabezado o alias y avisa las que faltan", () => {
		const { map, missing } = mapHeaders([
			"CÓDIGO",
			"nombre",
			"Clase",
			"Tipo",
			"Sede",
			"Área",
			"Habitación",
		]);
		expect(map).toMatchObject({
			code: 0,
			name: 1,
			class: 2,
			assetType: 3,
			site: 4,
			unit: 5,
			room: 6,
		});
		expect(missing).toEqual([]);
		expect(mapHeaders(["Código", "Nombre"]).missing).toEqual([
			"Clase",
			"Tipo de activo",
			"Sede",
			"Servicio",
		]);
	});

	it("convierte una fila válida", () => {
		const { map } = mapHeaders(headers);
		const cells = [
			"hab-101",
			"Habitación 101",
			"Habitación",
			"Habitación estándar",
			"Kennedy",
			"Urgencias",
			"",
			"Aislamiento",
			"2",
			"",
			"AF-1",
			"",
			"",
			"",
		];
		const { data, errors } = parseAssetRow(cells, map, 2);
		expect(errors).toEqual([]);
		expect(data).toMatchObject({
			row: 2,
			code: "HAB-101",
			class: "room",
			roomKind: "isolation",
			bedCount: 2,
			fixedAssetNumber: "AF-1",
			serial: null,
		});
	});

	it("señala errores de forma", () => {
		const { map } = mapHeaders(headers);
		const { data, errors } = parseAssetRow(
			["eq-1", "", "Mueble", "Bomba", "Kennedy", "Urgencias", "hab-1", "Suite", "1,5"],
			map,
			9,
		);
		expect(data.class).toBeNull();
		expect(data.room).toBe("HAB-1");
		expect(errors).toEqual([
			"La clase «Mueble» no es válida: usa Habitación o Equipo.",
			"El tipo de habitación «Suite» no existe.",
			"Camas debe ser un número entero; llegó «1,5».",
			"Falta nombre.",
		]);
		expect(parseAssetRow([], map, 3).errors[0]).toBe("Falta la clase (Habitación o Equipo).");
		expect(parseAssetRow([], {}, 3).data.code).toBe("");
	});

	it("detecta códigos repetidos y ordena habitaciones primero", () => {
		const { map } = mapHeaders(headers);
		const a = parseAssetRow(["E-1", "Bomba", "Equipo"], map, 2).data;
		const b = parseAssetRow(["H-1", "Hab", "Habitación"], map, 3).data;
		const c = parseAssetRow(["E-1", "Otra", "Equipo"], map, 4).data;
		const d = parseAssetRow(["", "Sin código", "Equipo"], map, 5).data;
		expect([...duplicateCodeErrors([a, b, c, d])]).toEqual([
			[4, "El código E-1 ya aparece en la fila 2."],
		]);
		expect(importOrder([a, b, c]).map((r) => r.row)).toEqual([3, 2, 4]);
	});

	it("lee CSV con punto y coma, comillas y saltos de línea", () => {
		const csv = '\uFEFFCódigo;Nombre\r\nH-1;"Habitación ""A""; norte"\n\n"E-2";"Línea\nnueva"';
		expect(parseCsv(csv)).toEqual([
			["Código", "Nombre"],
			["H-1", 'Habitación "A"; norte'],
			["E-2", "Línea\nnueva"],
		]);
		expect(parseCsv("a,b\n1,2\n")).toEqual([
			["a", "b"],
			["1", "2"],
		]);
	});
});
