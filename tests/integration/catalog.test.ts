import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { auditActions, BASE, Client, createUser } from "./helpers.ts";

const admin = new Client();
const quality = new Client();
const coordinatorKennedy = new Client();
const operator = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json & Json[];

beforeAll(async () => {
	await createUser({ username: "admin.cat", password: "Admin-Clave-1", roles: ["admin"] });
	await createUser({ username: "calidad.cat", password: "Calidad-Clave-1", roles: ["quality"] });
	await createUser({ username: "operario.cat", password: "Operario-Clave-1", roles: ["operator"] });
	const coordId = await createUser({
		username: "coord.kennedy",
		password: "Coord-Clave-1",
		roles: [],
	});
	await admin.login("admin.cat", "Admin-Clave-1");
	await quality.login("calidad.cat", "Calidad-Clave-1");
	await operator.login("operario.cat", "Operario-Clave-1");

	// Dos sedes; el coordinador solo tiene alcance sobre Kennedy.
	for (const [id, name] of [
		["sk", "Sede Kennedy"],
		["ss", "Sede Santa Ana"],
	]) {
		await env.DB.prepare("INSERT INTO sites (id, name) VALUES (?, ?)").bind(id, name).run();
	}
	await env.DB.prepare(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-ck', ?, 'role-coordinator', 'sk')",
	)
		.bind(coordId)
		.run();
	await coordinatorKennedy.login("coord.kennedy", "Coord-Clave-1");
});

describe("permisos del catálogo", () => {
	it("no deja ver el catálogo a un operario ni editarlo a Calidad", async () => {
		expect((await operator.request("GET", "/api/v1/catalog/sites")).status).toBe(403);
		const r = await quality.request("POST", "/api/v1/catalog/sites", { name: "Sede Norte" });
		expect(r.status).toBe(403);
		expect(r.headers.get("content-type")).toContain("application/problem+json");
	});
});

describe("estructura y activos", () => {
	let floorId: string;
	let unitId: string;
	let roomTypeId: string;
	let pumpTypeId: string;
	let roomId: string;

	it("crea piso y servicio con su ventana de trabajo", async () => {
		const floor = await json(
			await admin.request("POST", "/api/v1/catalog/floors", {
				siteId: "sk",
				name: "Piso 3",
				building: "Torre A",
				level: 3,
			}),
		);
		floorId = floor.id as string;
		const bad = await admin.request("POST", "/api/v1/catalog/units", {
			floorId,
			name: "Hospitalización",
			riskLevel: "semicritical",
			windowStart: "19:00",
			windowEnd: "07:00",
			skipSundays: true,
			skipHolidays: true,
		});
		expect(bad.status).toBe(422);
		expect((await json(bad)).errors).toMatchObject({
			windowEnd: ["La hora de fin debe ser posterior a la de inicio."],
		});
		const unit = await admin.request("POST", "/api/v1/catalog/units", {
			floorId,
			name: "Hospitalización",
			riskLevel: "semicritical",
			windowStart: "07:00",
			windowEnd: "19:00",
			skipSundays: true,
			skipHolidays: false,
		});
		expect(unit.status).toBe(201);
		const body = await json(unit);
		unitId = body.id as string;
		expect(body).toMatchObject({ siteId: "sk", skipSundays: true, skipHolidays: false });
		expect(await auditActions(unitId)).toEqual(["unit.created"]);
	});

	it("crea una habitación y ubica un equipo en ella (ADR 0018)", async () => {
		roomTypeId = (
			await json(
				await quality.request("POST", "/api/v1/catalog/asset-types", {
					class: "room",
					name: "Habitación individual",
					checkpointTemplateId: null,
					protocolId: null,
					standardMinutes: 45,
					requiresBiomedCheck: true,
				}),
			)
		).id as string;
		pumpTypeId = (
			await json(
				await quality.request("POST", "/api/v1/catalog/asset-types", {
					class: "equipment",
					name: "Bomba de infusión",
					checkpointTemplateId: null,
					protocolId: null,
					standardMinutes: 15,
					requiresBiomedCheck: true,
				}),
			)
		).id as string;
		const room = await json(
			await admin.request("POST", "/api/v1/catalog/assets", {
				class: "room",
				assetTypeId: roomTypeId,
				unitId,
				code: "hab-301",
				name: "Habitación 301",
				roomKind: "individual",
				bedCount: 1,
			}),
		);
		roomId = room.id as string;
		expect(room).toMatchObject({ code: "HAB-301", siteId: "sk", status: "active" });
		expect(room.qrToken).toMatch(/^[0-9a-f-]{36}$/);
		// El QR impreso abre el activo por su token.
		const byQr = await json(
			await quality.request("GET", `/api/v1/catalog/assets?qrToken=${String(room.qrToken)}`),
		);
		expect(byQr.map((a) => a.code)).toEqual(["HAB-301"]);

		const pump = await json(
			await admin.request("POST", "/api/v1/catalog/assets", {
				class: "equipment",
				assetTypeId: pumpTypeId,
				unitId,
				code: "EQ-9001",
				name: "Bomba 9001",
				roomId,
				serial: "",
			}),
		);
		expect(pump).toMatchObject({ roomId, roomCode: "HAB-301", serial: null });
		const rooms = await json(await admin.request("GET", "/api/v1/catalog/assets?class=room"));
		expect(rooms.find((a) => a.id === roomId)?.equipmentCount).toBe(1);
	});

	it("rechaza códigos repetidos, tipos de otra clase y equipos dentro de equipos", async () => {
		const dup = await admin.request("POST", "/api/v1/catalog/assets", {
			class: "room",
			assetTypeId: roomTypeId,
			unitId,
			code: "HAB-301",
			name: "Otra",
		});
		expect(dup.status).toBe(409);
		expect((await json(dup)).errors).toEqual({ code: ["Ya existe un activo con ese código."] });

		const wrongType = await admin.request("POST", "/api/v1/catalog/assets", {
			class: "room",
			assetTypeId: pumpTypeId,
			unitId,
			code: "HAB-302",
			name: "Habitación 302",
		});
		expect((await json(wrongType)).errors).toEqual({
			assetTypeId: ["El tipo elegido no corresponde a la clase del activo."],
		});

		const pumps = await json(await admin.request("GET", "/api/v1/catalog/assets?class=equipment"));
		const inPump = await admin.request("POST", "/api/v1/catalog/assets", {
			class: "equipment",
			assetTypeId: pumpTypeId,
			unitId,
			code: "EQ-9002",
			name: "Bomba 9002",
			roomId: pumps[0]?.id,
		});
		expect((await json(inPump)).errors).toEqual({
			roomId: ["Elija una habitación, no un equipo."],
		});
	});

	it("archiva sin borrar y deja restaurar", async () => {
		expect((await admin.request("POST", `/api/v1/catalog/assets/${roomId}/archive`)).status).toBe(
			200,
		);
		const active = await json(await admin.request("GET", "/api/v1/catalog/assets?class=room"));
		expect(active.some((a) => a.id === roomId)).toBe(false);
		const all = await json(
			await admin.request("GET", "/api/v1/catalog/assets?class=room&includeArchived=1"),
		);
		expect(all.find((a) => a.id === roomId)?.active).toBe(false);
		await admin.request("POST", `/api/v1/catalog/assets/${roomId}/restore`);
		expect(await auditActions(roomId)).toEqual([
			"asset.created",
			"asset.archived",
			"asset.restored",
		]);
	});
});

describe("alcance por sede", () => {
	it("el coordinador de Kennedy solo ve y edita cuadrillas de Kennedy", async () => {
		const own = await coordinatorKennedy.request("POST", "/api/v1/catalog/crews", {
			name: "Cuadrilla K",
			siteId: "sk",
			shift: "Día",
			shiftStart: "07:00",
			shiftEnd: "19:00",
			workDays: "1,2,3,4,5,6",
			capacityMinutes: 1320,
		});
		expect(own.status).toBe(201);
		const other = await coordinatorKennedy.request("POST", "/api/v1/catalog/crews", {
			name: "Cuadrilla S",
			siteId: "ss",
			shift: "Día",
			shiftStart: "07:00",
			shiftEnd: "19:00",
			workDays: "1,2,3,4,5,6",
			capacityMinutes: 1320,
		});
		expect(other.status).toBe(403);
		const sites = await json(await coordinatorKennedy.request("GET", "/api/v1/catalog/sites"));
		expect(sites.map((s) => s.id)).toEqual(["sk"]);
	});

	it("solo admite operarios activos como miembros", async () => {
		const crews = await json(await coordinatorKennedy.request("GET", "/api/v1/catalog/crews"));
		const crewId = crews[0]?.id as string;
		const bad = await coordinatorKennedy.request("PUT", `/api/v1/catalog/crews/${crewId}/members`, {
			userIds: ["user-calidad.cat"],
		});
		expect(bad.status).toBe(422);
		const ok = await coordinatorKennedy.request("PUT", `/api/v1/catalog/crews/${crewId}/members`, {
			userIds: ["user-operario.cat"],
		});
		expect(await json(ok)).toEqual({ memberIds: ["user-operario.cat"] });
	});
});

describe("plantillas y protocolos versionados", () => {
	let templateId: string;
	let firstPointId: string;

	it("crea una plantilla y sube la foto de referencia de un punto", async () => {
		const t = await json(
			await quality.request("POST", "/api/v1/catalog/checkpoint-templates", {
				name: "Habitación (EJEMPLO)",
				checkpoints: [
					{ name: "Baranda de cama", surfaceCategory: "near_patient" },
					{ name: "Manija de puerta", surfaceCategory: "high_touch" },
				],
			}),
		);
		templateId = t.id as string;
		const points = t.checkpoints as Json[];
		firstPointId = points[0]?.id as string;
		expect(t.version).toBe(1);

		// Firma mínima de WebP: «RIFF», tamaño y «WEBP».
		const photo = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
		const put = await exports.default.fetch(
			`${BASE}/api/v1/catalog/checkpoints/${firstPointId}/reference-photo`,
			{
				method: "PUT",
				headers: { "content-type": "image/webp", origin: BASE, cookie: quality.cookie ?? "" },
				body: photo,
			},
		);
		expect(put.status).toBe(200);
		const get = await quality.request(
			"GET",
			`/api/v1/catalog/checkpoints/${firstPointId}/reference-photo`,
		);
		expect(get.headers.get("content-type")).toBe("image/webp");
		expect(new Uint8Array(await get.arrayBuffer())).toEqual(photo);
		expect(await auditActions(firstPointId)).toEqual(["checkpoint.reference_photo_set"]);
	});

	it("rechaza formatos que no son imagen", async () => {
		const r = await exports.default.fetch(
			`${BASE}/api/v1/catalog/checkpoints/${firstPointId}/reference-photo`,
			{
				method: "PUT",
				headers: { "content-type": "text/plain", origin: BASE, cookie: quality.cookie ?? "" },
				body: "hola",
			},
		);
		expect(r.status).toBe(415);
		// Un archivo que dice ser imagen pero no lo es también se rechaza (Fase 5).
		const fake = await exports.default.fetch(
			`${BASE}/api/v1/catalog/checkpoints/${firstPointId}/reference-photo`,
			{
				method: "PUT",
				headers: { "content-type": "image/png", origin: BASE, cookie: quality.cookie ?? "" },
				body: "<script>alert(1)</script>",
			},
		);
		expect(fake.status).toBe(415);
	});

	it("publica una versión nueva que conserva la foto y no toca la anterior", async () => {
		const v2 = await json(
			await quality.request("POST", `/api/v1/catalog/checkpoint-templates/${templateId}/versions`, {
				checkpoints: [
					{ name: "Baranda de cama", surfaceCategory: "near_patient", copyPhotoFrom: firstPointId },
					{ name: "Control de llamado", surfaceCategory: "high_touch" },
				],
			}),
		);
		expect(v2.version).toBe(2);
		expect((v2.checkpoints as Json[]).map((p) => [p.name, p.hasPhoto])).toEqual([
			["Baranda de cama", true],
			["Control de llamado", false],
		]);
		const old = await env.DB.prepare("SELECT COUNT(*) AS n FROM checkpoints WHERE id = ?")
			.bind(firstPointId)
			.first<{ n: number }>();
		expect(old?.n).toBe(1);
		expect(await auditActions(templateId)).toEqual([
			"checkpoint_template.created",
			"checkpoint_template.version_published",
		]);
	});

	it("versiona protocolos y exige motivo solo en preguntas de sí o no", async () => {
		const p = await json(
			await quality.request("POST", "/api/v1/catalog/protocols", {
				name: "Habitación (EJEMPLO)",
				steps: [{ id: "a", text: "Retirar residuos", kind: "check", required: true }],
			}),
		);
		const bad = await quality.request(
			"POST",
			`/api/v1/catalog/protocols/${String(p.id)}/versions`,
			{
				steps: [
					{ id: "a", text: "Retirar residuos", kind: "check", required: true, reasonWhenNo: true },
				],
			},
		);
		expect(bad.status).toBe(422);
		const v2 = await json(
			await quality.request("POST", `/api/v1/catalog/protocols/${String(p.id)}/versions`, {
				steps: [
					{ id: "a", text: "Retirar residuos", kind: "check", required: true },
					{
						id: "battery",
						text: "¿Los equipos con batería quedan conectados?",
						kind: "yes_no",
						required: true,
						reasonWhenNo: true,
					},
				],
			}),
		);
		expect(v2).toMatchObject({ version: 2 });
		expect((v2.steps as Json[])[1]).toMatchObject({ kind: "yes_no", reasonWhenNo: true });
	});
});
