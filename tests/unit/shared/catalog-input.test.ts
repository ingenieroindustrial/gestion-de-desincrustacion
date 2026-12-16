import { describe, expect, it } from "vite-plus/test";
import {
	assetInput,
	assetTypeInput,
	assetUpdate,
	crewInput,
	crewMembersInput,
	crewUpdate,
	floorInput,
	luminometerInput,
	productInput,
	protocolInput,
	renameInput,
	siteInput,
	swabLotInput,
	templateInput,
	templateVersionInput,
	unitInput,
	unitUpdate,
} from "../../../src/shared/schemas/catalog-input.ts";

const firstMessage = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
	r.error?.issues[0]?.message;

describe("entradas del catálogo", () => {
	it("sede y piso", () => {
		expect(siteInput.parse({ name: " Kennedy ", address: "" })).toEqual({
			name: "Kennedy",
			address: null,
		});
		expect(firstMessage(siteInput.safeParse({ name: "K" }))).toBe("Escriba el nombre de la sede.");
		expect(floorInput.safeParse({ siteId: "s", name: "Piso 2", level: 2 }).success).toBe(true);
		expect(firstMessage(floorInput.safeParse({ siteId: "s", name: "P2", level: 1.5 }))).toBe(
			"Use un número entero.",
		);
	});

	it("servicio con ventana válida", () => {
		const unit = {
			floorId: "f",
			name: "Cirugía",
			riskLevel: "critical",
			windowStart: "18:00",
			windowEnd: "22:00",
			skipSundays: false,
			skipHolidays: true,
		};
		expect(unitInput.safeParse(unit).success).toBe(true);
		const bad = unitInput.safeParse({ ...unit, windowEnd: "17:00" });
		expect(bad.error?.issues[0]?.path).toEqual(["windowEnd"]);
		expect(unitUpdate.safeParse({ name: "Cirugía general" }).success).toBe(true);
		expect(unitUpdate.safeParse({ windowStart: "10:00", windowEnd: "09:00" }).success).toBe(false);
	});

	it("tipo de activo", () => {
		const t = {
			class: "room",
			name: "Habitación individual",
			checkpointTemplateId: null,
			protocolId: null,
			standardMinutes: 45,
			requiresBiomedCheck: true,
		};
		expect(assetTypeInput.safeParse(t).success).toBe(true);
		expect(firstMessage(assetTypeInput.safeParse({ ...t, standardMinutes: 2 }))).toBe(
			"La duración mínima es 5 minutos.",
		);
	});

	it("activo: código, habitación y equipo", () => {
		const room = {
			class: "room",
			assetTypeId: "t",
			unitId: "u",
			code: "hab-101",
			name: "Habitación 101",
			roomKind: "individual",
			bedCount: 1,
		};
		expect(assetInput.parse(room).code).toBe("HAB-101");
		expect(assetInput.safeParse({ ...room, roomId: "r" }).success).toBe(false);
		expect(firstMessage(assetInput.safeParse({ ...room, code: "A B" }))).toBe(
			"Use letras, números, punto, guion o guion bajo.",
		);
		const equipment = { ...room, class: "equipment", roomKind: null, bedCount: null, roomId: "r" };
		expect(assetInput.safeParse(equipment).success).toBe(true);
		expect(assetInput.safeParse({ ...equipment, bedCount: 2 }).success).toBe(false);
		expect(assetUpdate.safeParse({ name: "Monitor" }).success).toBe(true);
	});

	it("insumos", () => {
		expect(
			productInput.safeParse({ name: "Amonio", activeIngredient: "Cuaternario" }).success,
		).toBe(true);
		expect(
			luminometerInput.safeParse({
				brand: "Marca",
				model: "M1",
				serial: "S-1",
				verificationDueAt: "2027-01-01T00:00:00-05:00",
			}).success,
		).toBe(true);
		expect(
			firstMessage(swabLotInput.safeParse({ brand: "Marca", lot: "L1", expiresAt: "x" })),
		).toBe("La fecha no es válida.");
	});

	it("cuadrilla y miembros", () => {
		const crew = {
			name: "Cuadrilla Kennedy",
			siteId: "s",
			shift: "Día",
			shiftStart: "07:00",
			shiftEnd: "19:00",
			workDays: "1,2,3,4,5,6,7",
			capacityMinutes: 1320,
		};
		expect(crewInput.safeParse(crew).success).toBe(true);
		expect(crewInput.safeParse({ ...crew, shiftEnd: "06:00" }).error?.issues[0]?.path).toEqual([
			"shiftEnd",
		]);
		expect(firstMessage(crewInput.safeParse({ ...crew, capacityMinutes: 2000 }))).toBe(
			"Un turno no puede superar 1.440 minutos.",
		);
		expect(crewUpdate.safeParse({ capacityMinutes: 600 }).success).toBe(true);
		expect(crewMembersInput.safeParse({ userIds: ["a", "b"] }).success).toBe(true);
	});

	it("plantillas, protocolos y renombrar", () => {
		const checkpoints = [{ name: "Barandas", surfaceCategory: "near_patient" }];
		expect(templateInput.safeParse({ name: "Habitación", checkpoints }).success).toBe(true);
		expect(firstMessage(templateVersionInput.safeParse({ checkpoints: [] }))).toBe(
			"La plantilla necesita al menos un punto.",
		);
		expect(
			protocolInput.safeParse({
				name: "Protocolo",
				steps: [{ id: "p1", text: "Retirar residuos", kind: "check", required: true }],
			}).success,
		).toBe(true);
		expect(renameInput.safeParse({ name: "Nuevo nombre" }).success).toBe(true);
	});
});
