import { describe, expect, it } from "vite-plus/test";
import { homePathFor, navFor, shellFor } from "../../../src/shared/auth/roles.ts";

describe("navegación por rol", () => {
	it("usa el shell de campo solo para roles de piso", () => {
		expect(shellFor(["operator"])).toBe("field");
		expect(shellFor(["operator", "atp_verifier"])).toBe("field");
		expect(shellFor(["operator", "coordinator"])).toBe("desk");
		expect(shellFor([])).toBe("desk");
	});

	it("lleva a cada rol a su pantalla de inicio", () => {
		expect(homePathFor(["operator"])).toBe("/campo");
		expect(homePathFor(["biomedical"])).toBe("/campo/verificaciones");
		expect(homePathFor(["receiver"])).toBe("/campo/entregas");
		expect(homePathFor(["coordinator"])).toBe("/tablero");
		expect(homePathFor(["management"])).toBe("/tablero");
		expect(homePathFor(["requester"])).toBe("/solicitudes");
		expect(homePathFor([])).toBe("/perfil");
	});

	it("muestra solo las secciones permitidas", () => {
		expect(navFor(["management"]).map((i) => i.label)).toEqual(["Tablero", "Informes"]);
		expect(navFor(["admin"]).map((i) => i.label)).toContain("Usuarios");
		expect(navFor(["operator"]).map((i) => i.label)).toEqual(["Mi turno", "Perfil"]);
	});
});
