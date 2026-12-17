import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { canonicalJson, sha256Hex } from "../../src/shared/handover/canonical.ts";
import { generateCertificate } from "../../src/worker/handover/certificate.ts";
import { hashSecret } from "../../src/worker/security/password.ts";
import { createOrder, one, run, seedCatalog } from "./fixtures.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const biomed = new Client();
const receiver = new Client();
const coordinator = new Client();
const outsider = new Client();
const anonymous = new Client();

const SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1L9 9"/></svg>';
/** Basta con la firma PNG y un tamaño mínimo: el servidor no decodifica la imagen. */
const PNG = btoa(
	String.fromCharCode(
		0x89,
		0x50,
		0x4e,
		0x47,
		0x0d,
		0x0a,
		0x1a,
		0x0a,
		...Array.from({ length: 200 }, () => 0),
	),
);
const RECEIVER_PIN = "482915";

let keySeq = 0;
const key = () => `entrega-clave-${String(++keySeq).padStart(4, "0")}`;
const post = (client: Client, path: string, body: unknown) =>
	client.request("POST", `/api/v1${path}`, body, { headers: { "idempotency-key": key() } });
const statusOf = async (id: string) =>
	(await one<{ status: string }>("SELECT status FROM work_orders WHERE id = ?", id))?.status;
const now = () => new Date().toISOString();

/** Lleva una OD desde ASIGNADA hasta PENDIENTE_ENTREGA por el flujo de campo real. */
async function readyForHandover(id: string) {
	await createOrder(id, "assigned");
	expect(
		(
			await post(biomed, `/field/orders/${id}/execution`, {
				method: "code",
				capturedAt: now(),
				equipment: [{ assetId: "e1", physicalState: "Bueno", functionalState: "Funciona" }],
			})
		).status,
	).toBe(200);
	const atp = await post(biomed, `/field/orders/${id}/atp`, {
		luminometerId: "l1",
		swabLotId: "lot1",
		readings: ["cp1", "cp2", "cp3"].map((cp) => ({ checkpointId: cp, rlu: 40, capturedAt: now() })),
	});
	expect(atp.status).toBe(200);
	expect(await statusOf(id)).toBe("pending_handover");
}

const external = {
	kind: "external",
	fullName: "María Fernanda Ruiz",
	documentType: "CC",
	documentNumber: "52123456",
	jobTitle: "Jefe de enfermería",
	unitName: "Hospitalización 4.º piso",
};

async function currentPolicyVersion() {
	const body = (await (await biomed.request("GET", "/api/v1/handover/policy")).json()) as {
		version: number;
	};
	return body.version;
}

beforeAll(async () => {
	await seedCatalog();
	await createUser({ username: "biomedica", password: "Biomed-Clave-1", roles: ["biomedical"] });
	const receiverId = await createUser({
		username: "jefe.piso4",
		password: "Recibe-Clave-1",
		roles: [],
	});
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_unit_id) VALUES ('ur-r4', ?, 'role-receiver', 'u1')",
		receiverId,
	);
	await createUser({ username: "coordina", password: "Coordina-Clave-1", roles: ["coordinator"] });
	const outsiderId = await createUser({
		username: "biomed.sa",
		password: "Biomed-Clave-2",
		roles: [],
	});
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-sa', ?, 'role-biomedical', 's2')",
		outsiderId,
	);
	await biomed.login("biomedica", "Biomed-Clave-1");
	await receiver.login("jefe.piso4", "Recibe-Clave-1");
	await coordinator.login("coordina", "Coordina-Clave-1");
	await outsider.login("biomed.sa", "Biomed-Clave-2");
});

describe("PIN del receptor", () => {
	it("exige la contraseña y rechaza un PIN obvio", async () => {
		expect(
			(
				await receiver.request("PUT", "/api/v1/auth/pin", {
					currentPassword: "otra",
					pin: "482915",
				})
			).status,
		).toBe(422);
		const weak = await receiver.request("PUT", "/api/v1/auth/pin", {
			currentPassword: "Recibe-Clave-1",
			pin: "123456",
		});
		expect(weak.status).toBe(422);
		const ok = await receiver.request("PUT", "/api/v1/auth/pin", {
			currentPassword: "Recibe-Clave-1",
			pin: RECEIVER_PIN,
		});
		expect(ok.status).toBe(204);
		const state = (await (await receiver.request("GET", "/api/v1/auth/pin")).json()) as {
			hasPin: boolean;
		};
		expect(state.hasPin).toBe(true);
	});
});

describe("entrega firmada (ADR 0023)", () => {
	it("muestra el resumen con los receptores del servicio y la política vigente", async () => {
		await readyForHandover("100001");
		const response = await biomed.request("GET", "/api/v1/handover/orders/100001");
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			order: { status: string };
			readings: { checkpoint: string; band: string }[];
			equipment: { assetCode: string }[];
			receivers: { fullName: string; hasPin: boolean }[];
			policy: { version: number; isExample: boolean };
		};
		expect(body.order.status).toBe("pending_handover");
		expect(body.readings).toHaveLength(3);
		expect(body.equipment.map((e) => e.assetCode)).toEqual(["EQ-0001"]);
		expect(body.receivers).toEqual([
			expect.objectContaining({ fullName: "Persona jefe.piso4", hasPin: true }),
		]);
		expect(body.policy).toMatchObject({ version: 1, isExample: true });
		expect((await outsider.request("GET", "/api/v1/handover/orders/100001")).status).toBe(403);
	});

	it("bloquea el PIN tras varios intentos fallidos", async () => {
		await readyForHandover("100002");
		const version = await currentPolicyVersion();
		const sign = (pin: string) =>
			post(biomed, "/handover/orders/100002/sign", {
				receiver: { kind: "user", userId: "user-jefe.piso4", pin },
				accepted: true,
				policyVersion: version,
				signatureSvg: SVG,
				signaturePngBase64: PNG,
			});
		const first = await sign("000111");
		expect(first.status).toBe(422);
		expect(JSON.stringify(await first.json())).toContain("Le quedan 4 intentos");
		for (let i = 0; i < 3; i++) expect((await sign("000111")).status).toBe(422);
		expect((await sign("000111")).status).toBe(423);
		// Bloqueado: ni el PIN correcto pasa hasta que venza el bloqueo.
		expect((await sign(RECEIVER_PIN)).status).toBe(423);
		expect(await statusOf("100002")).toBe("pending_handover");
		await run(
			"UPDATE users SET pin_locked_until = NULL, pin_failed_attempts = 0 WHERE id = 'user-jefe.piso4'",
		);
	});

	it("firma con PIN, cierra la OD, guarda la firma y un hash que se puede recalcular", async () => {
		const version = await currentPolicyVersion();
		const response = await post(biomed, "/handover/orders/100002/sign", {
			receiver: { kind: "user", userId: "user-jefe.piso4", pin: RECEIVER_PIN },
			accepted: true,
			policyVersion: version,
			signatureSvg: SVG,
			signaturePngBase64: PNG,
		});
		expect(response.status).toBe(201);
		const body = (await response.json()) as {
			verificationCode: string;
			payloadSha256: string;
			verificationUrl: string;
		};
		expect(body.verificationCode).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
		expect(body.verificationUrl).toContain(`/verificar/${body.verificationCode}`);
		expect(await statusOf("100002")).toBe("closed");

		const row = await one<{
			payloadJson: string;
			payloadSha256: string;
			svgKey: string;
			pngKey: string;
			receiverName: string;
		}>(
			`SELECT payload_json AS payloadJson, payload_sha256 AS payloadSha256, signature_svg_key AS svgKey,
			signature_png_key AS pngKey, receiver_name AS receiverName FROM handovers WHERE work_order_id = '100002'`,
		);
		expect(row?.receiverName).toBe("Persona jefe.piso4");
		expect(await sha256Hex(row?.payloadJson ?? "")).toBe(body.payloadSha256);
		const payload = JSON.parse(row?.payloadJson ?? "{}") as Record<string, unknown>;
		expect(canonicalJson(payload)).toBe(row?.payloadJson);
		expect(payload).toMatchObject({
			signatureSha256: await sha256Hex(SVG),
			policyVersion: 1,
			receiver: { kind: "user", fullName: "Persona jefe.piso4" },
		});
		expect(await (await env.FILES.get(row?.svgKey ?? ""))?.text()).toBe(SVG);
		expect(await env.FILES.head(row?.pngKey ?? "")).not.toBeNull();
		expect(await auditActions("100002")).toContain("work_order.handover_signed");

		// Una OD cerrada no se firma de nuevo.
		const again = await post(biomed, "/handover/orders/100002/sign", {
			receiver: external,
			accepted: true,
			policyVersion: version,
			signatureSvg: SVG,
			signaturePngBase64: PNG,
		});
		expect(again.status).toBe(409);
	});

	it("acepta un receptor externo con documento y rechaza una política desactualizada", async () => {
		await readyForHandover("100003");
		const stale = await post(biomed, "/handover/orders/100003/sign", {
			receiver: external,
			accepted: true,
			policyVersion: 99,
			signatureSvg: SVG,
			signaturePngBase64: PNG,
		});
		expect(stale.status).toBe(409);
		expect(((await stale.json()) as { code: string }).code).toBe("policy_changed");

		const unsafe = await post(biomed, "/handover/orders/100003/sign", {
			receiver: external,
			accepted: true,
			policyVersion: 1,
			signatureSvg: '<svg onload="alert(1)"></svg>',
			signaturePngBase64: PNG,
		});
		expect(unsafe.status).toBe(422);

		const ok = await post(biomed, "/handover/orders/100003/sign", {
			receiver: external,
			accepted: true,
			policyVersion: 1,
			signatureSvg: SVG,
			signaturePngBase64: PNG,
		});
		expect(ok.status).toBe(201);
		const saved = await one<{ kind: string; doc: string }>(
			"SELECT receiver_kind AS kind, receiver_document_number AS doc FROM handovers WHERE work_order_id = '100003'",
		);
		expect(saved).toEqual({ kind: "external", doc: "52123456" });
	});
});

describe("verificación pública", () => {
	it("confirma el acta sin datos personales y tolera el código escrito a mano", async () => {
		const cert = await one<{ code: string }>(
			"SELECT verification_code AS code FROM handover_certificates WHERE work_order_id = '100003'",
		);
		const code = cert?.code ?? "";
		const typed = code.toLowerCase().replaceAll("-", " ").replaceAll("0", "o");
		const response = await anonymous.request(
			"GET",
			`/api/v1/public/verify/${encodeURIComponent(typed)}`,
		);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body).toMatchObject({
			verificationCode: code,
			valid: true,
			hashMatches: true,
			workOrderCode: "DES-2026-100003",
			asset: { code: "HAB-412" },
			receiverKind: "external",
			addenda: [],
		});
		const text = JSON.stringify(body);
		expect(text).not.toContain("María");
		expect(text).not.toContain("52123456");
		expect((await anonymous.request("GET", "/api/v1/public/verify/AAAA-BBBB-CCCC")).status).toBe(
			404,
		);
		expect((await anonymous.request("GET", "/api/v1/public/verify/corto")).status).toBe(404);
	});
});

describe("acta PDF", () => {
	it("genera el PDF con Browser Run, lo guarda en R2 y lo entrega con sesión", async () => {
		const cert = await one<{ id: string }>(
			"SELECT id FROM handover_certificates WHERE work_order_id = '100003'",
		);
		let html = "";
		const fakeBrowser = {
			quickAction: async (_action: string, options: { html: string }) => {
				html = options.html;
				return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), {
					headers: { "content-type": "application/pdf" },
				});
			},
		} as unknown as Env["BROWSER"];
		const status = await generateCertificate(
			{ DB: env.DB, FILES: env.FILES, BROWSER: fakeBrowser },
			cert?.id ?? "",
			"https://gestion.example",
		);
		expect(status).toBe("ready");
		expect(html).toContain("Acta de entrega de desincrustación");
		expect(html).toContain("HAB-412");
		expect(html).toContain("https://gestion.example/verificar/");
		expect(html).toContain("María Fernanda Ruiz");

		const pdf = await biomed.request("GET", "/api/v1/handover/orders/100003/certificate.pdf");
		expect(pdf.status).toBe(200);
		expect(pdf.headers.get("content-type")).toBe("application/pdf");
		expect(new Uint8Array(await pdf.arrayBuffer()).slice(0, 4)).toEqual(
			new Uint8Array([0x25, 0x50, 0x44, 0x46]),
		);
	});

	it("si el navegador no responde, la entrega sigue firmada y el acta queda pendiente", async () => {
		const cert = await one<{ id: string }>(
			"SELECT id FROM handover_certificates WHERE work_order_id = '100002'",
		);
		const busy = {
			quickAction: async () => new Response("{}", { status: 429 }),
		} as unknown as Env["BROWSER"];
		expect(
			await generateCertificate(
				{ DB: env.DB, FILES: env.FILES, BROWSER: busy },
				cert?.id ?? "",
				"https://x",
			),
		).toBe("pending");
		const row = await one<{ status: string; lastError: string }>(
			"SELECT status, last_error AS lastError FROM handover_certificates WHERE id = ?",
			cert?.id,
		);
		expect(row).toEqual({ status: "pending", lastError: "browser_429" });
		expect(await statusOf("100002")).toBe("closed");
	});
});

describe("rechazo y adendas", () => {
	it("el rechazo devuelve la OD a reproceso con un intento nuevo y sin gastar reprocesos", async () => {
		await readyForHandover("100004");
		const short = await post(biomed, "/handover/orders/100004/reject", { reason: "sucio" });
		expect(short.status).toBe(422);
		const response = await post(biomed, "/handover/orders/100004/reject", {
			reason: "Quedan residuos visibles en la baranda de la cama.",
			receiverName: "Jefe de turno",
		});
		expect(response.status).toBe(201);
		const order = await one<{ status: string; attempt: number; reworkCount: number }>(
			"SELECT status, attempt, rework_count AS reworkCount FROM work_orders WHERE id = '100004'",
		);
		expect(order).toEqual({ status: "rework", attempt: 2, reworkCount: 0 });
		// En el campo se miden de nuevo todos los puntos.
		const detail = (await (await biomed.request("GET", "/api/v1/field/orders/100004")).json()) as {
			checkpoints: unknown[];
			rejection: { reason: string } | null;
		};
		expect(detail.checkpoints).toHaveLength(3);
		expect(detail.rejection?.reason).toContain("residuos visibles");
		expect(await auditActions("100004")).toContain("work_order.handover_rejected");
	});

	it("agrega adendas solo a OD cerradas, sin cambiar el hash, y la verificación las cuenta", async () => {
		const open = await post(coordinator, "/handover/orders/100004/addenda", {
			reason: "Corrección",
			body: "No aplica todavía porque la orden sigue abierta.",
		});
		expect(open.status).toBe(409);
		const before = await one<{ hash: string; code: string }>(
			`SELECT h.payload_sha256 AS hash, c.verification_code AS code FROM handovers h
			JOIN handover_certificates c ON c.handover_id = h.id WHERE h.work_order_id = '100003'`,
		);
		const response = await post(coordinator, "/handover/orders/100003/addenda", {
			reason: "Corrección del cargo",
			body: "El cargo correcto del receptor es Coordinadora de enfermería.",
		});
		expect(response.status).toBe(201);
		const after = await one<{ hash: string }>(
			"SELECT payload_sha256 AS hash FROM handovers WHERE work_order_id = '100003'",
		);
		expect(after?.hash).toBe(before?.hash);
		const verify = (await (
			await anonymous.request("GET", `/api/v1/public/verify/${before?.code}`)
		).json()) as { addenda: unknown[]; valid: boolean };
		expect(verify.addenda).toHaveLength(1);
		expect(verify.valid).toBe(true);
		// Las entregas y adendas son de solo inserción.
		await expect(
			run("UPDATE handovers SET receiver_name = 'x' WHERE work_order_id = '100003'"),
		).rejects.toThrow();
		await expect(run("DELETE FROM addenda")).rejects.toThrow();
	});
});

describe("bandeja y política", () => {
	it("la bandeja de entregas del receptor respeta su servicio", async () => {
		await readyForHandover("100005");
		const mine = (await (await receiver.request("GET", "/api/v1/handover/pending")).json()) as {
			orders: { code: string }[];
		};
		expect(mine.orders.map((o) => o.code)).toContain("DES-2026-100005");
		const other = (await (await outsider.request("GET", "/api/v1/handover/pending")).json()) as {
			orders: unknown[];
		};
		expect(other.orders).toEqual([]);
	});

	it("solo el Administrador publica una política nueva y la versión sube", async () => {
		const body = {
			title: "Política de firma electrónica",
			body: "Texto aprobado por la clínica para la firma electrónica de actas de entrega de desincrustación.",
			acceptanceText: "Recibo a satisfacción y firmo de forma electrónica.",
		};
		expect(
			(await coordinator.request("POST", "/api/v1/admin/signature-policies", body)).status,
		).toBe(403);
		await createUser({ username: "admin", password: "Admin-Clave-1", roles: ["admin"] });
		await run(
			"UPDATE users SET pin_hash = ? WHERE id = 'user-admin'",
			await hashSecret("975318", 1_000),
		);
		const admin = new Client();
		await admin.login("admin", "Admin-Clave-1");
		const response = await admin.request("POST", "/api/v1/admin/signature-policies", body);
		expect(response.status).toBe(201);
		expect(await currentPolicyVersion()).toBe(2);
	});
});
