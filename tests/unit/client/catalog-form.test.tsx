import { describe, expect, it } from "vite-plus/test";
import {
	bogotaDate,
	formatWorkDays,
	fromBogotaDate,
} from "../../../src/client/routes/catalog/format.ts";
import {
	type FieldDef,
	toBody,
	toForm,
} from "../../../src/client/routes/catalog/ResourceSection.tsx";

const fields: FieldDef[] = [
	{ name: "name", label: "Nombre", kind: "text" },
	{ name: "brand", label: "Marca", kind: "text", optional: true },
	{ name: "minutes", label: "Minutos", kind: "number", optional: true },
	{ name: "siteId", label: "Sede", kind: "select", options: [] },
	{ name: "expiresAt", label: "Vence", kind: "date", optional: true },
	{ name: "active", label: "Activo", kind: "checkbox" },
	{
		name: "roomId",
		label: "Habitación",
		kind: "select",
		options: [],
		optional: true,
		visible: (v) => v.assetClass === "equipment",
	},
];

describe("formularios del catálogo", () => {
	it("convierte una fila en valores de formulario", () => {
		const form = toForm(fields, {
			name: "Cuadrilla",
			minutes: 90,
			siteId: "s1",
			expiresAt: "2026-12-31T05:00:00.000Z",
			active: true,
		});
		expect(form).toMatchObject({
			name: "Cuadrilla",
			brand: "",
			minutes: "90",
			siteId: "s1",
			expiresAt: "2026-12-31",
			active: true,
		});
	});

	it("al crear omite opcionales vacíos y normaliza números y fechas", () => {
		const body = toBody(
			fields,
			{
				name: " Nueva ",
				brand: "",
				minutes: "1,5",
				siteId: "s1",
				expiresAt: "2026-12-31",
				active: false,
				assetClass: "equipment",
				roomId: "",
			},
			null,
		);
		expect(body).toEqual({
			name: "Nueva",
			minutes: 1.5,
			siteId: "s1",
			expiresAt: fromBogotaDate("2026-12-31"),
			active: false,
			roomId: null,
		});
	});

	it("al editar envía solo lo que cambió y limpia lo que deja de aplicar", () => {
		const initial = {
			name: "A",
			brand: "X",
			minutes: "10",
			siteId: "s1",
			expiresAt: "",
			active: true,
			assetClass: "equipment",
			roomId: "r1",
		};
		const body = toBody(fields, { ...initial, brand: "", assetClass: "room" }, initial);
		expect(body).toEqual({ brand: "", roomId: null });
	});

	it("muestra fechas y días en hora de Bogotá", () => {
		expect(bogotaDate("2026-01-01T04:59:00.000Z")).toBe("2025-12-31");
		expect(fromBogotaDate("2026-01-01")).toBe("2026-01-01T00:00:00-05:00");
		expect(formatWorkDays("1,2,3,4,5")).toBe("Lun a Vie");
		expect(formatWorkDays("1,2,3,4,5,6,7")).toBe("Todos los días");
		expect(formatWorkDays("1,3")).toBe("Lun, Mié");
	});
});
