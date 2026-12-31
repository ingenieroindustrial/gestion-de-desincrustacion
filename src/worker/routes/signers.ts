import { type Context, Hono } from "hono";
import { normalizeText } from "../../shared/catalog-import.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { signerInput, signersImport, signerUpdate } from "../../shared/signature/schemas.ts";
import { audit } from "../audit.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { OPERATE, requireAny } from "../http/access.ts";
import { ApiError, readJson } from "../http/problem.ts";

/**
 * Firmas registradas de los biomédicos (ADR 0048). Las lee quien puede firmar rondas; solo el
 * Administrador las cambia. El trazo nunca va a la bitácora.
 */

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const SELECT =
	"SELECT id, full_name AS fullName, job_title AS jobTitle, signature_svg AS signatureSvg, can_review AS canReview, active FROM signers";

interface SignerRow {
	id: string;
	fullName: string;
	jobTitle: string | null;
	signatureSvg: string;
	canReview: number;
	active: number;
}
const signerJson = (s: SignerRow) => ({
	...s,
	canReview: s.canReview === 1,
	active: s.active === 1,
});

async function load(db: D1Database, id: string) {
	const row = await db.prepare(`${SELECT} WHERE id = ?`).bind(id).first<SignerRow>();
	if (!row) throw new ApiError(404, "not_found", "Firma no encontrada");
	return row;
}

/** Dos firmas activas con el mismo nombre no se distinguirían en la lista. */
async function ensureFree(db: D1Database, fullName: string, except?: string) {
	const { results } = await db
		.prepare("SELECT id, full_name AS fullName FROM signers WHERE active = 1")
		.all<{ id: string; fullName: string }>();
	const key = normalizeText(fullName);
	if (results.some((s) => s.id !== except && normalizeText(s.fullName) === key))
		throw new ApiError(409, "duplicate", "Ya existe", undefined, {
			fullName: ["Ya hay una firma con ese nombre."],
		});
}

async function setActive(c: Context<AppEnv>, active: boolean) {
	const db = c.env.DB;
	const before = await load(db, c.req.param("id") ?? "");
	if (active) await ensureFree(db, before.fullName, before.id);
	await db
		.prepare(`UPDATE signers SET active = ?, updated_at = ${NOW} WHERE id = ?`)
		.bind(active ? 1 : 0, before.id)
		.run();
	await audit(c, {
		action: `signer.${active ? "restored" : "archived"}`,
		entity: "signer",
		entityId: before.id,
	});
	return c.json(signerJson(await load(db, before.id)));
}

const admin = requireRole("admin");

export const signerRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		requireAny(c.get("user"), OPERATE);
		const archived = c.req.query("includeArchived") === "1";
		const { results } = await c.env.DB.prepare(
			`${SELECT}${archived ? "" : " WHERE active = 1"} ORDER BY full_name COLLATE NOCASE`,
		).all<SignerRow>();
		return c.json({ items: results.map(signerJson) });
	})
	.post("/", admin, async (c) => {
		const body = await readJson(c, signerInput);
		const db = c.env.DB;
		await ensureFree(db, body.fullName);
		const id = uuidv7();
		await db
			.prepare(
				"INSERT INTO signers (id, full_name, job_title, signature_svg, can_review, created_by) VALUES (?, ?, ?, ?, ?, ?)",
			)
			.bind(
				id,
				body.fullName,
				body.jobTitle,
				body.signatureSvg,
				body.canReview ? 1 : 0,
				c.get("user").id,
			)
			.run();
		await audit(c, {
			action: "signer.created",
			entity: "signer",
			entityId: id,
			diff: { fullName: body.fullName, canReview: body.canReview ?? false },
		});
		return c.json(signerJson(await load(db, id)), 201);
	})
	/** Carga del Excel: el mismo nombre actualiza su firma; los demás no se tocan. */
	.post("/import", admin, async (c) => {
		const { signers } = await readJson(c, signersImport);
		const db = c.env.DB;
		const { results } = await db
			.prepare("SELECT id, full_name AS fullName FROM signers ORDER BY active")
			.all<{ id: string; fullName: string }>();
		const known = new Map(results.map((s) => [normalizeText(s.fullName), s.id]));
		const unique = new Map(signers.map((s) => [normalizeText(s.fullName), s]));
		const statements = [...unique].map(([key, s]) => {
			const id = known.get(key);
			return id
				? db
						.prepare(
							`UPDATE signers SET signature_svg = ?, active = 1, updated_at = ${NOW} WHERE id = ?`,
						)
						.bind(s.signatureSvg, id)
				: db
						.prepare(
							"INSERT INTO signers (id, full_name, signature_svg, created_by) VALUES (?, ?, ?, ?)",
						)
						.bind(uuidv7(), s.fullName, s.signatureSvg, c.get("user").id);
		});
		await db.batch(statements);
		const updated = [...unique.keys()].filter((k) => known.has(k)).length;
		const result = { created: unique.size - updated, updated };
		await audit(c, {
			action: "signer.imported",
			entity: "signer",
			entityId: "import",
			diff: result,
		});
		return c.json(result);
	})
	.patch("/:id", admin, async (c) => {
		const body = await readJson(c, signerUpdate);
		const db = c.env.DB;
		const before = await load(db, c.req.param("id"));
		if (body.fullName) await ensureFree(db, body.fullName, before.id);
		const next = {
			fullName: body.fullName ?? before.fullName,
			jobTitle: body.jobTitle === undefined ? before.jobTitle : body.jobTitle,
			signatureSvg: body.signatureSvg ?? before.signatureSvg,
			canReview: (body.canReview ?? before.canReview === 1) ? 1 : 0,
		};
		await db
			.prepare(
				`UPDATE signers SET full_name = ?, job_title = ?, signature_svg = ?, can_review = ?, updated_at = ${NOW} WHERE id = ?`,
			)
			.bind(next.fullName, next.jobTitle, next.signatureSvg, next.canReview, before.id)
			.run();
		await audit(c, {
			action: "signer.updated",
			entity: "signer",
			entityId: before.id,
			diff: {
				from: before.fullName,
				to: next.fullName,
				signatureChanged: next.signatureSvg !== before.signatureSvg,
				canReview: next.canReview === 1,
			},
		});
		return c.json(signerJson(await load(db, before.id)));
	})
	.post("/:id/archive", admin, (c) => setActive(c, false))
	.post("/:id/restore", admin, (c) => setActive(c, true));
