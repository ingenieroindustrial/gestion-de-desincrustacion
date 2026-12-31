import { describe, expect, it } from "vite-plus/test";
import {
	areaEquipmentOf,
	areaSuggestions,
	groupMatcher,
	nextUnitName,
	parseEquipmentSheet,
} from "../../../src/shared/round/area-equipment.ts";

describe("hoja de equipos por área", () => {
	it("arrastra el área de la celda combinada, limpia espacios y no repite equipos", () => {
		const groups = parseEquipmentSheet([
			["", "Equipos por área"],
			["Área", "Equipo"],
			["UCI", "monitor  de signos"],
			["", "Bomba de infusión"],
			["", "bomba de infusion"],
			["Hospitalización ", "Cama"],
			["", ""],
			["uci", "Cama"],
			["Sin equipos", ""],
		]);
		expect(groups).toEqual([
			{ name: "UCI", equipment: ["Monitor de signos", "Bomba de infusión", "Cama"] },
			{ name: "Hospitalización", equipment: ["Cama"] },
		]);
	});

	it("lee las áreas que van al lado y baja las mayúsculas sostenidas", () => {
		expect(
			parseEquipmentSheet([
				["", "Areas", "Equipos relacionados", "", ""],
				["", "TAC 1", "Inyector", "TAC 2", "Inyector"],
				["", "", "Termohigrómetro", "", "Calentador"],
				["", "RX 1", "EQUIPO DE RAYOS X CONVENCIONAL", "", ""],
				["", "Consultorio", "ECG", "", ""],
			]),
		).toEqual([
			{ name: "TAC 1", equipment: ["Inyector", "Termohigrómetro"] },
			{ name: "TAC 2", equipment: ["Inyector", "Calentador"] },
			{ name: "RX 1", equipment: ["Equipo de rayos X convencional"] },
			{ name: "Consultorio", equipment: ["ECG"] },
		]);
	});

	it("no toma por área una columna con otro título", () => {
		expect(
			parseEquipmentSheet([
				["Área", "Equipo", "Observaciones", "Marca"],
				["UCI", "Cama", "Nueva", "Ejemplo"],
			]),
		).toEqual([{ name: "UCI", equipment: ["Cama"] }]);
	});

	it("sin encabezados usa las dos primeras columnas e ignora equipos sin área", () => {
		expect(
			parseEquipmentSheet([
				["", "Suelto"],
				["Salas", "Lámpara"],
			]),
		).toEqual([{ name: "Salas", equipment: ["Lámpara"] }]);
	});
});

describe("qué grupo le toca a cada área", () => {
	const names = [
		"Hospitalización",
		"UCI",
		"Carro de paro",
		"Hemodinamia Sala",
		"H. Recuperación",
		"Equipos de pasillo/ Cuartos de equipos",
		"Salas",
	];
	const match = groupMatcher(names.map((name) => ({ name })));
	const of = (name: string, unitName = "", typeName = "", kind: "room" | "equipment" = "room") =>
		match({ name, unitName, typeName, class: kind })?.name ?? null;

	it("por el nombre, y si empatan gana lo que aparece primero", () => {
		expect(of("Carro de paro UCI", "UCI", "Carro de paro", "equipment")).toBe("Carro de paro");
		expect(of("Cuarto de equipos 2")).toBe("Equipos de pasillo/ Cuartos de equipos");
		expect(of("Sala 3", "Cirugía")).toBe("Salas");
		expect(of("Hemodinamia sala 1")).toBe("Hemodinamia Sala");
	});

	it("si el nombre no dice nada, por el tipo o el servicio; el servicio no vale para un equipo", () => {
		expect(of("Habitación 314", "Hospitalización")).toBe("Hospitalización");
		expect(of("Box 9", "Cuidado coronario", "Cubículo UCI")).toBe("UCI");
		expect(of("Autoclave", "Hospitalización", "Autoclave", "equipment")).toBeNull();
		expect(of("Oftalmología", "Consulta externa")).toBeNull();
	});
});

describe("unidades del mismo equipo", () => {
	const list = ["Bomba de infusión", "Monitor 2"];
	it("reconoce la unidad numerada sin confundir un nombre que termina en número", () => {
		expect(areaEquipmentOf("Bomba de infusión 3", list)).toBe("Bomba de infusión");
		expect(areaEquipmentOf("Monitor 2", list)).toBe("Monitor 2");
		expect(areaEquipmentOf("Ventilador", list)).toBeNull();
	});
	it("numera con el siguiente libre", () => {
		expect(nextUnitName("Cama", [])).toBe("Cama");
		expect(nextUnitName("Cama", ["Cama"])).toBe("Cama 2");
		expect(nextUnitName("Cama", ["Cama", "Cama 4", "Cama eléctrica"])).toBe("Cama 5");
	});
});

describe("con qué empieza la ronda", () => {
	it("sin grupo queda como estaba", () => {
		const own = [{ name: "Monitor", serial: "MN-1" }];
		expect(areaSuggestions(own, [], ["Baranda"])).toEqual({
			equipment: own,
			surfaces: ["Baranda"],
		});
	});
	it("con grupo, cada equipo es también una superficie y el del catálogo no se repite", () => {
		expect(
			areaSuggestions(
				[{ name: "Monitor", serial: "MN-1" }],
				["monitor", "Cama"],
				["Cama", "Baranda"],
			),
		).toEqual({
			equipment: [
				{ name: "Monitor", serial: "MN-1" },
				{ name: "Cama", serial: null },
			],
			surfaces: ["Monitor", "Cama", "Baranda"],
		});
	});
});
