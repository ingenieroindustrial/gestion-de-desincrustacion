import { type Context, Hono } from "hono";
import type { RoleKey } from "../../../db/schema/people.ts";
import { sha256Hex } from "../../shared/handover/canonical.ts";
import { type HandoverPayload, hashPayload } from "../../shared/handover/payload.ts";
import {
	addendumSchema,
	DEFAULT_ACCEPTANCE_TEXT,
	rejectHandoverSchema,
	signaturePolicySchema,
	signHandoverSchema,
} from "../../shared/handover/schemas.ts";
import {
	afterPinFailure,
	pinLocked,
	readHandoverSettings,
} from "../../shared/handover/settings.ts";
import {
	newVerificationCode,
	normalizeVerificationCode,
} from "../../shared/handover/verification.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { transition } from "../../shared/work-order/state-machine.ts";
import { audit } from "../audit.ts";
import { canAccessScope, requireAuth, requireRole } from "../auth/middleware.ts";
import { effectiveRoles, loadRoles } from "../auth/session.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { generateCertificate, verificationUrl } from "../handover/certificate.ts";
import {
	assertHandle,
	HANDOVER_ROLES,
	lastAttemptReadings,
	loadHead,
	loadSummary,
	type OrderHead,
	type OrderSummary,
} from "../handover/summary.ts";
import { idempotent } from "../http/idempotency.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { verifySecret } from "../security/password.ts";

/** Entrega con firma del receptor, acta PDF, adendas y verificación pública (ADR 0023). */

type C = Context<AppEnv>;
type D1 = D1Database;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const ADDENDUM_ROLES: RoleKey[] = ["coordinator", "admin", "biomedical"];

function conflict(code: string, title: string, detail: string): never {
	throw new ApiError(409, code, title, detail);
}

async function loadSettings(db: D1) {
	const { results } = await db
		.prepare(
			"SELECT key, value_json AS valueJson, version FROM settings WHERE key LIKE 'handover.%'",
		)
		.all<{ key: string; valueJson: string; version: number }>();
	return readHandoverSettings(results);
}

interface PolicyRow {
	version: number;
	title: string;
	body: string;
	acceptanceText: string;
	isExample: number;
	publishedAt: string;
}

async function currentPolicy(db: D1): Promise<PolicyRow | null> {
	return db
		.prepare(
			`SELECT version, title, body, acceptance_text AS acceptanceText, is_example AS isExample,
			published_at AS publishedAt FROM signature_policies ORDER BY version DESC LIMIT 1`,
		)
		.first<PolicyRow>();
}

const policyJson = (p: PolicyRow | null) =>
	p
		? {
				version: p.version,
				title: p.title,
				body: p.body,
				acceptanceText: p.acceptanceText,
				isExample: p.isExample === 1,
				publishedAt: p.publishedAt,
			}
		: {
				version: 0,
				title: "Sin política publicada",
				body: "",
				acceptanceText: DEFAULT_ACCEPTANCE_TEXT,
				isExample: true,
				publishedAt: null,
			};

/** Filtro SQL del alcance de los roles de entrega del usuario (sede o servicio). */
function scopeFilter(user: CurrentUser, roles: RoleKey[]): { sql: string; binds: string[] } {
	const grants = user.roles.filter((g) => roles.includes(g.role));
	if (grants.some((g) => g.siteId === null && g.unitId === null))
		return { sql: "1 = 1", binds: [] };
	const parts: string[] = [];
	const binds: string[] = [];
	for (const g of grants) {
		if (g.unitId) {
			parts.push("a.unit_id = ?");
			binds.push(g.unitId);
		} else if (g.siteId) {
			parts.push("f.site_id = ?");
			binds.push(g.siteId);
		}
	}
	return parts.length ? { sql: `(${parts.join(" OR ")})`, binds } : { sql: "1 = 0", binds: [] };
}

/** Receptores con usuario que cubren la sede o el servicio de la OD. */
async function receiversFor(db: D1, head: OrderHead) {
	const { results } = await db
		.prepare(
			`SELECT DISTINCT us.id, us.full_name AS fullName, us.job_title AS jobTitle,
			CASE WHEN us.pin_hash IS NULL THEN 0 ELSE 1 END AS hasPin
			FROM users us JOIN user_roles ur ON ur.user_id = us.id JOIN roles r ON r.id = ur.role_id
			WHERE r.key = 'receiver' AND us.active = 1
			AND (ur.scope_site_id IS NULL OR ur.scope_site_id = ?)
			AND (ur.scope_unit_id IS NULL OR ur.scope_unit_id = ?)
			ORDER BY us.full_name`,
		)
		.bind(head.siteId, head.unitId)
		.all<{ id: string; fullName: string; jobTitle: string | null; hasPin: number }>();
	return results.map((r) => ({ ...r, hasPin: r.hasPin === 1 }));
}

export async function certificateOf(db: D1, workOrderId: string) {
	return db
		.prepare(
			`SELECT c.id, c.verification_code AS code, c.status, c.generated_at AS generatedAt,
			c.attempts, c.pdf_key AS pdfKey, h.payload_sha256 AS payloadSha256, h.signed_at AS signedAt,
			h.receiver_name AS receiverName
			FROM handover_certificates c JOIN handovers h ON h.id = c.handover_id
			WHERE c.work_order_id = ? ORDER BY c.created_at DESC LIMIT 1`,
		)
		.bind(workOrderId)
		.first<{
			id: string;
			code: string;
			status: "pending" | "ready";
			generatedAt: string | null;
			attempts: number;
			pdfKey: string | null;
			payloadSha256: string;
			signedAt: string;
			receiverName: string;
		}>();
}

export function summaryJson(summary: OrderSummary) {
	const h = summary.head;
	return {
		order: {
			id: h.id,
			code: h.code,
			status: h.status,
			kind: h.kind,
			scheduledDate: h.scheduledDate,
			attempt: h.attempt,
			reworkCount: h.reworkCount,
			extraAttempts: h.extraAttempts,
		},
		asset: {
			id: h.assetId,
			code: h.assetCode,
			name: h.assetName,
			class: h.assetClass,
			typeName: h.typeName,
			unit: h.unit,
			floor: h.floor,
			site: h.site,
		},
		execution: summary.execution,
		equipment: summary.equipment,
		readings: lastAttemptReadings(summary.readings),
		attempts: summary.readings.reduce((max, r) => Math.max(max, r.attempt), 0),
		acceptance: summary.acceptance,
		photos: summary.photos.map(({ sha256: _sha, ...p }) => p),
		rejections: summary.rejections,
		addenda: summary.addenda,
	};
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
	const binary = atob(value);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

/** Verifica el PIN del receptor y lleva la cuenta de intentos fallidos. */
async function checkReceiverPin(c: C, head: OrderHead, userId: string, pin: string) {
	const db = c.env.DB;
	const settings = await loadSettings(db);
	const target = await db
		.prepare(
			`SELECT id, full_name AS fullName, job_title AS jobTitle, document_type AS documentType,
			document_number AS documentNumber, pin_hash AS pinHash, pin_failed_attempts AS failures,
			pin_locked_until AS lockedUntil, active FROM users WHERE id = ?`,
		)
		.bind(userId)
		.first<{
			id: string;
			fullName: string;
			jobTitle: string | null;
			documentType: string | null;
			documentNumber: string | null;
			pinHash: string | null;
			failures: number;
			lockedUntil: string | null;
			active: number;
		}>();
	const roles = target?.active ? effectiveRoles(await loadRoles(c.get("db"), target.id)) : [];
	if (!target || !canAccessScope(roles, "receiver", { siteId: head.siteId, unitId: head.unitId })) {
		throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
			"receiver.userId": ["Esa persona no puede recibir entregas de este servicio."],
		});
	}
	const now = new Date();
	if (pinLocked(target.lockedUntil, now)) {
		throw new ApiError(
			423,
			"pin_locked",
			"PIN bloqueado temporalmente",
			"Hubo demasiados intentos fallidos. Espere unos minutos o identifique al receptor con su documento.",
		);
	}
	if (!target.pinHash) {
		throw new ApiError(
			422,
			"pin_not_set",
			"El receptor no tiene PIN",
			"Pídale que lo defina en «Perfil», o identifíquelo con su documento.",
		);
	}
	if (!(await verifySecret(pin, target.pinHash))) {
		const next = afterPinFailure(target.failures, settings, now);
		await db
			.prepare(
				`UPDATE users SET pin_failed_attempts = ?, pin_locked_until = ?, updated_at = ${NOW} WHERE id = ?`,
			)
			.bind(next.failures, next.lockedUntil, target.id)
			.run();
		await audit(c, {
			action: next.lockedUntil ? "handover.pin_locked" : "handover.pin_failed",
			entity: "user",
			entityId: target.id,
			diff: { workOrderId: head.id },
		});
		if (next.lockedUntil) {
			throw new ApiError(
				423,
				"pin_locked",
				"PIN bloqueado temporalmente",
				"Hubo demasiados intentos fallidos. Espere unos minutos o identifique al receptor con su documento.",
			);
		}
		const left = settings.pinMaxFailures - next.failures;
		throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
			"receiver.pin": [
				`El PIN no es correcto. Le quedan ${left} ${left === 1 ? "intento" : "intentos"}.`,
			],
		});
	}
	if (target.failures > 0) {
		await db
			.prepare(`UPDATE users SET pin_failed_attempts = 0, updated_at = ${NOW} WHERE id = ?`)
			.bind(target.id)
			.run();
	}
	return target;
}

export const handoverRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...HANDOVER_ROLES))
	/** OD listas para entregar en el alcance del usuario (bandeja «Entregas»). */
	.get("/pending", async (c) => {
		const scope = scopeFilter(c.get("user"), HANDOVER_ROLES);
		const { results } = await c.env.DB.prepare(
			`SELECT wo.id, wo.code, wo.scheduled_date AS scheduledDate, wo.updated_at AS readySince,
			a.code AS assetCode, a.name AS assetName, a.class AS assetClass, u.name AS unit, f.name AS floor, s.name AS site
			FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
			JOIN floors f ON f.id = u.floor_id JOIN sites s ON s.id = f.site_id
			WHERE wo.staged = 0 AND wo.status = 'pending_handover' AND ${scope.sql}
			ORDER BY wo.updated_at LIMIT 200`,
		)
			.bind(...scope.binds)
			.all();
		return c.json({ orders: results });
	})
	.get("/policy", async (c) => c.json(policyJson(await currentPolicy(c.env.DB))))
	.get("/orders/:id", async (c) => {
		const db = c.env.DB;
		const head = await loadHead(db, c.req.param("id"));
		assertHandle(c.get("user"), head);
		const [summary, receivers, policy, certificate, settings] = await Promise.all([
			loadSummary(db, head),
			receiversFor(db, head),
			currentPolicy(db),
			head.status === "closed" ? certificateOf(db, head.id) : null,
			loadSettings(db),
		]);
		return c.json({
			...summaryJson(summary),
			receivers,
			policy: policyJson(policy),
			certificate: certificate
				? {
						code: certificate.code,
						status: certificate.status,
						generatedAt: certificate.generatedAt,
						payloadSha256: certificate.payloadSha256,
						signedAt: certificate.signedAt,
						receiverName: certificate.receiverName,
						verificationUrl: verificationUrl(new URL(c.req.url).origin, certificate.code),
					}
				: null,
			settings: { geolocation: settings.geolocation },
		});
	})
	.post("/orders/:id/sign", idempotent, async (c) => {
		const body = await readJson(c, signHandoverSchema);
		const db = c.env.DB;
		const user = c.get("user");
		const head = await loadHead(db, c.req.param("id"));
		assertHandle(user, head);
		const step = transition(
			head.status,
			{ type: "sign_handover" },
			{
				hasUnfitEquipment: false,
				reworkCount: head.reworkCount,
				maxReworkAttempts: 0,
				extraAttemptsAuthorized: head.extraAttempts,
			},
		);
		if (!step.ok) conflict(step.code, "No se puede firmar la entrega", step.message);

		const policy = await currentPolicy(db);
		if (!policy || policy.version !== body.policyVersion) {
			conflict(
				"policy_changed",
				"La política de firma cambió",
				"Hay una versión nueva de la política. Muéstresela al receptor y firme de nuevo.",
			);
		}
		const png = decodeBase64(body.signaturePngBase64);
		if (png.length < 100 || PNG_MAGIC.some((b, i) => png[i] !== b)) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				signaturePngBase64: ["La firma no es válida. Firme de nuevo."],
			});
		}

		const r = body.receiver;
		const receiver: HandoverPayload["receiver"] =
			r.kind === "user"
				? await checkReceiverPin(c, head, r.userId, r.pin).then((t) => ({
						kind: "user" as const,
						userId: t.id,
						fullName: t.fullName,
						documentType: t.documentType,
						documentNumber: t.documentNumber,
						jobTitle: t.jobTitle,
						unitName: head.unit,
					}))
				: {
						kind: "external",
						userId: null,
						fullName: r.fullName,
						documentType: r.documentType,
						documentNumber: r.documentNumber.toUpperCase(),
						jobTitle: r.jobTitle,
						unitName: r.unitName,
					};

		const summary = await loadSummary(db, head);
		const signatureSha256 = await sha256Hex(body.signatureSvg);
		const signedAt = new Date().toISOString();
		const payload: HandoverPayload = {
			schema: 1,
			workOrder: {
				id: head.id,
				code: head.code,
				kind: head.kind,
				scheduledDate: head.scheduledDate,
				attempts: summary.readings.reduce((max, x) => Math.max(max, x.attempt), 0),
				reworkCount: head.reworkCount,
				extraAttempts: head.extraAttempts,
			},
			asset: {
				id: head.assetId,
				code: head.assetCode,
				name: head.assetName,
				class: head.assetClass,
				site: head.site,
				unit: head.unit,
				floor: head.floor,
			},
			execution: summary.execution,
			equipment: summary.equipment,
			readings: summary.readings.map((x) => ({
				attempt: x.attempt,
				checkpoint: x.checkpoint,
				rlu: x.rlu,
				band: x.band,
				thresholdVersion: x.thresholdVersion,
				luminometer: x.luminometer,
				swabLot: x.swabLot,
				measuredBy: x.measuredBy,
				measuredAt: x.measuredAt,
			})),
			acceptance: summary.acceptance,
			photos: summary.photos.map((p) => ({
				kind: p.kind,
				attempt: p.attempt,
				sha256: p.sha256,
				capturedAt: p.capturedAt,
			})),
			receiver,
			presentedBy: user.fullName,
			signatureSha256,
			policyVersion: policy.version,
			signedAt,
		};
		const { json, sha256 } = await hashPayload(payload);

		const handoverId = uuidv7();
		const certificateId = uuidv7();
		const code = newVerificationCode();
		const svgKey = `signature-${head.id}-${handoverId}.svg`;
		const pngKey = `signature-${head.id}-${handoverId}.png`;
		await Promise.all([
			c.env.FILES.put(svgKey, body.signatureSvg, {
				httpMetadata: { contentType: "image/svg+xml" },
				sha256: signatureSha256,
			}),
			c.env.FILES.put(pngKey, png, { httpMetadata: { contentType: "image/png" } }),
		]);

		const guard = "EXISTS (SELECT 1 FROM work_orders WHERE id = ? AND status = 'pending_handover')";
		const results = await db.batch([
			db
				.prepare(
					`INSERT INTO handovers (id, work_order_id, attempt, outcome, presented_by, receiver_kind, receiver_user_id,
					receiver_name, receiver_document_type, receiver_document_number, receiver_job_title, receiver_unit,
					signature_svg_key, signature_png_key, signature_sha256, payload_json, payload_sha256, policy_version,
					ip, user_agent, geo_json, signed_at, created_by)
					SELECT ?, ?, ?, 'signed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ? WHERE ${guard}`,
				)
				.bind(
					handoverId,
					head.id,
					head.attempt,
					user.id,
					receiver.kind,
					receiver.userId,
					receiver.fullName,
					receiver.documentType,
					receiver.documentNumber,
					receiver.jobTitle,
					receiver.unitName,
					svgKey,
					pngKey,
					signatureSha256,
					json,
					sha256,
					policy.version,
					c.req.header("cf-connecting-ip") ?? null,
					c.req.header("user-agent")?.slice(0, 300) ?? null,
					signedAt,
					user.id,
					head.id,
				),
			db
				.prepare(
					`INSERT INTO handover_certificates (id, handover_id, work_order_id, verification_code, status, created_by)
					SELECT ?, ?, ?, ?, 'pending', ? WHERE ${guard}`,
				)
				.bind(certificateId, handoverId, head.id, code, user.id, head.id),
			db
				.prepare(
					`UPDATE work_orders SET status = 'closed', closed_at = ?, updated_at = ${NOW}
					WHERE id = ? AND status = 'pending_handover'`,
				)
				.bind(signedAt, head.id),
		]);
		if (!results[2]?.meta.changes) {
			conflict(
				"invalid_transition",
				"No se puede firmar la entrega",
				"La orden ya no está pendiente de entrega.",
			);
		}
		await audit(c, {
			action: "work_order.handover_signed",
			entity: "work_order",
			entityId: head.id,
			diff: {
				from: "pending_handover",
				to: "closed",
				handoverId,
				payloadSha256: sha256,
				receiverKind: receiver.kind,
			},
		});

		const origin = new URL(c.req.url).origin;
		c.executionCtx.waitUntil(generateCertificate(c.env, certificateId, origin));
		return c.json(
			{
				status: "closed",
				handoverId,
				verificationCode: code,
				verificationUrl: verificationUrl(origin, code),
				payloadSha256: sha256,
				signedAt,
				certificateStatus: "pending",
			},
			201,
		);
	})
	.post("/orders/:id/reject", idempotent, async (c) => {
		const body = await readJson(c, rejectHandoverSchema);
		const db = c.env.DB;
		const user = c.get("user");
		const head = await loadHead(db, c.req.param("id"));
		assertHandle(user, head);
		const step = transition(
			head.status,
			{ type: "reject_handover", reason: body.reason },
			{
				hasUnfitEquipment: false,
				reworkCount: head.reworkCount,
				maxReworkAttempts: 0,
				extraAttemptsAuthorized: head.extraAttempts,
			},
		);
		if (!step.ok) conflict(step.code, "No se puede rechazar la entrega", step.message);
		const settings = await loadSettings(db);
		const handoverId = uuidv7();
		const signedAt = new Date().toISOString();
		const results = await db.batch([
			db
				.prepare(
					`INSERT INTO handovers (id, work_order_id, attempt, outcome, presented_by, receiver_name, rejection_reason,
					ip, user_agent, signed_at, created_by)
					SELECT ?, ?, ?, 'rejected', ?, ?, ?, ?, ?, ?, ?
					WHERE EXISTS (SELECT 1 FROM work_orders WHERE id = ? AND status = 'pending_handover')`,
				)
				.bind(
					handoverId,
					head.id,
					head.attempt,
					user.id,
					body.receiverName?.trim() || null,
					body.reason,
					c.req.header("cf-connecting-ip") ?? null,
					c.req.header("user-agent")?.slice(0, 300) ?? null,
					signedAt,
					user.id,
					head.id,
				),
			// Intento nuevo: Biomédica relimpia y mide de nuevo todos los puntos (ADR 0023).
			db
				.prepare(
					`UPDATE work_orders SET status = 'rework', attempt = attempt + 1, rework_count = rework_count + ?,
					updated_at = ${NOW} WHERE id = ? AND status = 'pending_handover'`,
				)
				.bind(settings.rejectionCountsAsRework ? 1 : 0, head.id),
		]);
		if (!results[1]?.meta.changes) {
			conflict(
				"invalid_transition",
				"No se puede rechazar la entrega",
				"La orden ya no está pendiente de entrega.",
			);
		}
		await audit(c, {
			action: "work_order.handover_rejected",
			entity: "work_order",
			entityId: head.id,
			diff: { from: "pending_handover", to: "rework", handoverId, reason: body.reason },
		});
		return c.json({ status: "rework", handoverId }, 201);
	})
	/** Estado del acta; si quedó pendiente, intenta generarla otra vez. */
	.get("/orders/:id/certificate.pdf", async (c) => {
		const db = c.env.DB;
		const head = await loadHead(db, c.req.param("id"));
		assertHandle(c.get("user"), head, [...HANDOVER_ROLES, "management", "quality"]);
		let cert = await certificateOf(db, head.id);
		if (!cert) throw new ApiError(404, "not_found", "La orden no tiene acta");
		if (cert.status !== "ready") {
			await generateCertificate(c.env, cert.id, new URL(c.req.url).origin);
			cert = await certificateOf(db, head.id);
		}
		if (!cert || cert.status !== "ready" || !cert.pdfKey) {
			throw new ApiError(
				503,
				"certificate_pending",
				"El acta todavía no está lista",
				"La entrega quedó firmada y guardada. El PDF se genera apenas haya cupo; intente de nuevo más tarde.",
			);
		}
		const object = await c.env.FILES.get(cert.pdfKey);
		if (!object) throw new ApiError(404, "not_found", "No se encontró el PDF del acta");
		return new Response(object.body, {
			headers: {
				"content-type": "application/pdf",
				"content-disposition": `inline; filename="acta-${head.code}.pdf"`,
				"cache-control": "private, no-store",
			},
		});
	})
	.post("/orders/:id/addenda", requireRole(...ADDENDUM_ROLES), async (c) => {
		const body = await readJson(c, addendumSchema);
		const db = c.env.DB;
		const user = c.get("user");
		const head = await loadHead(db, c.req.param("id"));
		assertHandle(user, head, ADDENDUM_ROLES);
		if (head.status !== "closed") {
			conflict(
				"invalid_transition",
				"No se puede agregar la adenda",
				"Las adendas solo se agregan a órdenes cerradas. Antes del cierre, corrija el registro.",
			);
		}
		const id = uuidv7();
		const signedAt = new Date().toISOString();
		await db
			.prepare(
				"INSERT INTO addenda (id, work_order_id, reason, body, signed_by, signed_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
			)
			.bind(id, head.id, body.reason, body.body, user.id, signedAt, user.id)
			.run();
		await audit(c, {
			action: "work_order.addendum",
			entity: "work_order",
			entityId: head.id,
			diff: { addendumId: id, reason: body.reason },
		});
		return c.json(
			{ id, reason: body.reason, body: body.body, signedBy: user.fullName, signedAt },
			201,
		);
	});

/** Política de firma electrónica: el Administrador publica versiones nuevas (§4.6). */
export const signaturePolicyRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole("admin"))
	.get("/", async (c) => {
		const { results } = await c.env.DB.prepare(
			`SELECT p.version, p.title, p.body, p.acceptance_text AS acceptanceText, p.is_example AS isExample,
			p.published_at AS publishedAt, us.full_name AS publishedBy
			FROM signature_policies p LEFT JOIN users us ON us.id = p.published_by ORDER BY p.version DESC`,
		).all<PolicyRow & { publishedBy: string | null }>();
		return c.json({
			policies: results.map((p) => ({ ...policyJson(p), publishedBy: p.publishedBy })),
		});
	})
	.post("/", async (c) => {
		const body = await readJson(c, signaturePolicySchema);
		const db = c.env.DB;
		const user = c.get("user");
		const current = await currentPolicy(db);
		const version = (current?.version ?? 0) + 1;
		const publishedAt = new Date().toISOString();
		await db
			.prepare(
				`INSERT INTO signature_policies (id, version, title, body, acceptance_text, is_example, published_by, published_at, created_by)
				VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
			)
			.bind(
				uuidv7(),
				version,
				body.title,
				body.body,
				body.acceptanceText,
				user.id,
				publishedAt,
				user.id,
			)
			.run();
		await audit(c, {
			action: "signature_policy.published",
			entity: "signature_policy",
			entityId: String(version),
		});
		return c.json({ version, publishedAt }, 201);
	});

/**
 * Verificación pública del acta (§4.6): sin sesión y sin datos personales.
 * Solo confirma activo, fecha, sede y que el hash guardado coincide.
 */
export const publicVerifyRoutes = new Hono<AppEnv>().get("/:code", async (c) => {
	const code = normalizeVerificationCode(c.req.param("code"));
	const notFound = () =>
		new ApiError(
			404,
			"certificate_not_found",
			"No encontramos esa acta",
			"Revise el código. Si lo escribió a mano, compare con el que aparece bajo el QR.",
		);
	if (!code) throw notFound();
	const db = c.env.DB;
	const row = await db
		.prepare(
			`SELECT c.status, c.generated_at AS generatedAt, h.payload_json AS payloadJson, h.payload_sha256 AS payloadSha256,
			h.signed_at AS signedAt, h.policy_version AS policyVersion, wo.id AS workOrderId, wo.code, wo.status AS orderStatus,
			a.code AS assetCode, a.name AS assetName, u.name AS unit, s.name AS site
			FROM handover_certificates c JOIN handovers h ON h.id = c.handover_id
			JOIN work_orders wo ON wo.id = c.work_order_id JOIN assets a ON a.id = wo.asset_id
			JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id JOIN sites s ON s.id = f.site_id
			WHERE c.verification_code = ?`,
		)
		.bind(code)
		.first<{
			status: string;
			generatedAt: string | null;
			payloadJson: string;
			payloadSha256: string;
			signedAt: string;
			policyVersion: number;
			workOrderId: string;
			code: string;
			orderStatus: string;
			assetCode: string;
			assetName: string;
			unit: string;
			site: string;
		}>();
	if (!row) throw notFound();
	const { results: addenda } = await db
		.prepare("SELECT signed_at AS signedAt FROM addenda WHERE work_order_id = ? ORDER BY signed_at")
		.bind(row.workOrderId)
		.all<{ signedAt: string }>();
	const hashMatches = (await sha256Hex(row.payloadJson)) === row.payloadSha256;
	const payload = JSON.parse(row.payloadJson) as HandoverPayload;
	return c.json({
		verificationCode: code,
		valid: hashMatches && row.orderStatus === "closed",
		hashMatches,
		payloadSha256: row.payloadSha256,
		workOrderCode: row.code,
		asset: { code: row.assetCode, name: row.assetName, unit: row.unit, site: row.site },
		signedAt: row.signedAt,
		policyVersion: row.policyVersion,
		receiverKind: payload.receiver.kind,
		certificateReady: row.status === "ready",
		addenda: addenda.map((a) => ({ signedAt: a.signedAt })),
	});
});
