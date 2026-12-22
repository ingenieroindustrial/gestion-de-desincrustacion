import { describe, expect, it } from "vite-plus/test";
import { ACTIVE_ROLES, canOpen, homePathFor, NAV, navFor } from "../../../src/shared/auth/roles.ts";

describe("navegación por rol", () => {
	it("lleva a cada rol a su pantalla de inicio", () => {
		expect(homePathFor(["biomedical"])).toBe("/seguimiento");
		expect(homePathFor(["biomedical", "coordinator"])).toBe("/dashboard");
		expect(homePathFor(["coordinator"])).toBe("/dashboard");
		expect(homePathFor(["management"])).toBe("/dashboard");
		// Los roles retirados no dan acceso a ninguna sección (ADR 0028).
		expect(homePathFor(["requester"])).toBe("/perfil");
		expect(homePathFor([])).toBe("/perfil");
	});

	it("muestra solo las secciones permitidas", () => {
		expect(navFor(["admin"]).map((i) => i.label)).toEqual([
			"Dashboard",
			"Programación",
			"Órdenes",
			"Seguimiento Biomédica",
			"Ronda actividades desincrustación",
			"Informes",
			"Catálogo",
			"Usuarios",
			"Configuración",
		]);
		expect(navFor(["management"]).map((i) => i.label)).toEqual(["Dashboard"]);
		expect(navFor(["biomedical"]).map((i) => i.to)).toEqual([
			"/dashboard",
			"/programacion",
			"/seguimiento",
			"/ronda",
		]);
		expect(navFor(["operator", "receiver", "requester"])).toEqual([]);
	});

	it("Órdenes, Informes, Catálogo, Usuarios y Configuración son solo del Administrador (ADR 0038)", () => {
		const reserved = [
			"/ordenes",
			"/ordenes/",
			"/informes",
			"/catalogo/activos",
			"/admin/usuarios",
			"/admin/configuracion",
			"/admin/firma",
		];
		for (const path of reserved) {
			expect(canOpen(path, ["admin"]), path).toBe(true);
			for (const role of ACTIVE_ROLES.filter((r) => r !== "admin"))
				expect(canOpen(path, [role]), `${role} ${path}`).toBe(false);
		}
		for (const role of ACTIVE_ROLES)
			for (const path of ["/dashboard", "/ordenes/0190", "/ronda/informe", "/perfil", "/"])
				expect(canOpen(path, [role]), `${role} ${path}`).toBe(true);
	});

	it("cada sección tiene un lugar propio en la barra del teléfono y solo roles vigentes", () => {
		const bar = navFor(["admin"]).sort((a, b) => a.mobile - b.mobile);
		expect(bar.slice(0, 4).map((i) => i.short)).toEqual([
			"Dashboard",
			"Programación",
			"Seguimiento",
			"Ronda",
		]);
		expect(new Set(NAV.map((i) => i.mobile)).size).toBe(NAV.length);
		for (const item of NAV)
			for (const role of item.roles) expect(ACTIVE_ROLES as readonly string[]).toContain(role);
	});
});
