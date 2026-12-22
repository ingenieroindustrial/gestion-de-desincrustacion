import { describe, expect, it } from "vite-plus/test";
import { ACTIVE_ROLES, homePathFor, NAV, navFor } from "../../../src/shared/auth/roles.ts";

describe("navegación por rol", () => {
	it("lleva a cada rol a su pantalla de inicio", () => {
		expect(homePathFor(["biomedical"])).toBe("/seguimiento");
		expect(homePathFor(["biomedical", "coordinator"])).toBe("/tablero");
		expect(homePathFor(["coordinator"])).toBe("/tablero");
		expect(homePathFor(["management"])).toBe("/tablero");
		// Los roles retirados no dan acceso a ninguna sección (ADR 0028).
		expect(homePathFor(["requester"])).toBe("/perfil");
		expect(homePathFor([])).toBe("/perfil");
	});

	it("muestra solo las secciones permitidas", () => {
		expect(navFor(["admin"]).map((i) => i.label)).toEqual([
			"Tablero",
			"Programación",
			"Órdenes",
			"Seguimiento Biomédica",
			"Ronda actividades desincrustación",
			"Informes",
			"Catálogo",
			"Usuarios",
			"Configuración",
		]);
		expect(navFor(["management"]).map((i) => i.label)).toEqual(["Tablero", "Informes"]);
		expect(navFor(["biomedical"]).map((i) => i.to)).toEqual([
			"/tablero",
			"/programacion",
			"/ordenes",
			"/seguimiento",
			"/ronda",
			"/informes",
		]);
		expect(navFor(["operator", "receiver", "requester"])).toEqual([]);
	});

	it("cada sección tiene un lugar propio en la barra del teléfono y solo roles vigentes", () => {
		expect(new Set(NAV.map((i) => i.mobile)).size).toBe(NAV.length);
		for (const item of NAV)
			for (const role of item.roles) expect(ACTIVE_ROLES as readonly string[]).toContain(role);
	});
});
