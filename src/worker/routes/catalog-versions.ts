import { type Context, Hono } from "hono";
import type { RoleKey } from "../../../db/schema/people.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { protocolStepsSchema } from "../../shared/schemas/catalog.ts";
import {
	protocolInput,
	protocolVersionInput,
	renameInput,
	templateInput,
	templateVersionInput,
} from "../../shared/schemas/catalog-input.ts";
import { audit } from "../audit.ts";
import type { AppEnv } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { matchesImageType } from "../security/image.ts";

/**
 * Plantillas de puntos de control y protocolos, versionados (§4.1). Guardar una
 * versión la publica: las OD ya creadas conservan la versión con la que nacieron
 * (`versions_snapshot_json`), así que un cambio nunca altera registros pasados.
 */
const READ: RoleKey[] = ["admin", "coordinator", "quality"];
const WRITE: RoleKey[] = ["admin", "quality"];
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Fotos de referencia: formatos y tamaño admitidos (se comprimen en el navegador). */
export const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"] as const;
export const PHOTO_MAX_BYTES = 400 * 1024;

function allow(c: Context<AppEnv>, roles: RoleKey[]) {
	if (!c.get("user").roles.some((g) => roles.includes(g.role))) {
		throw new ApiError(
			403,
			"forbidden",
			"No tienes permiso",
			"Tu rol no permite realizar esta acción.",
		);
	}
}

function notFound(what: string): never {
	throw new ApiError(404, "not_found", `${what} no encontrado`);
}

async function nextVersion(db: D1Database, table: string, column: string, parentId: string) {
	const row = await db
		.prepare(`SELECT COALESCE(MAX(version), 0) + 1 AS v FROM ${table} WHERE ${column} = ?`)
		.bind(parentId)
		.first<{ v: number }>();
	return row?.v ?? 1;
}

interface CheckpointRow {
	id: string;
	versionId: string;
	name: string;
	surfaceCategory: string;
	sortOrder: number;
	hasPhoto: number;
}

async function templateList(db: D1Database, onlyId?: string) {
	const filter = onlyId ? "WHERE t.id = ?" : "";
	const templates = await db
		.prepare(
			`SELECT t.id, t.name, t.active, v.id AS versionId, v.version, v.published_at AS publishedAt,
			(SELECT COUNT(*) FROM asset_types a WHERE a.checkpoint_template_id = t.id AND a.active = 1) AS typeCount
			FROM checkpoint_templates t
			LEFT JOIN checkpoint_template_versions v ON v.id = (
				SELECT id FROM checkpoint_template_versions WHERE template_id = t.id ORDER BY version DESC LIMIT 1)
			${filter} ORDER BY t.name`,
		)
		.bind(...(onlyId ? [onlyId] : []))
		.all<{
			id: string;
			name: string;
			active: number;
			versionId: string | null;
			version: number | null;
			publishedAt: string | null;
			typeCount: number;
		}>();
	const versionIds = templates.results.flatMap((t) => (t.versionId ? [t.versionId] : []));
	const points = versionIds.length
		? (
				await db
					.prepare(
						`SELECT id, template_version_id AS versionId, name, surface_category AS surfaceCategory,
						sort_order AS sortOrder, reference_photo_key IS NOT NULL AS hasPhoto
						FROM checkpoints WHERE template_version_id IN (${versionIds.map(() => "?").join(",")})
						ORDER BY sort_order`,
					)
					.bind(...versionIds)
					.all<CheckpointRow>()
			).results
		: [];
	return templates.results.map((t) => ({
		id: t.id,
		name: t.name,
		active: t.active === 1,
		version: t.version,
		publishedAt: t.publishedAt,
		typeCount: t.typeCount,
		checkpoints: points
			.filter((p) => p.versionId === t.versionId)
			.map(({ versionId: _v, hasPhoto, ...p }) => ({ ...p, hasPhoto: hasPhoto === 1 })),
	}));
}

/** Inserta una versión publicada con sus puntos; copia las fotos que se piden conservar. */
async function insertTemplateVersion(
	db: D1Database,
	templateId: string,
	userId: string,
	checkpoints: Array<{
		name: string;
		surfaceCategory: string;
		copyPhotoFrom?: string | null | undefined;
	}>,
) {
	const version = await nextVersion(db, "checkpoint_template_versions", "template_id", templateId);
	const versionId = uuidv7();
	await db.batch([
		db
			.prepare(
				`INSERT INTO checkpoint_template_versions (id, template_id, version, published_at, created_by)
				VALUES (?, ?, ?, ${NOW}, ?)`,
			)
			.bind(versionId, templateId, version, userId),
		...checkpoints.map((cp, i) =>
			db
				.prepare(
					`INSERT INTO checkpoints (id, template_version_id, name, surface_category, sort_order, reference_photo_key, created_by)
					VALUES (?, ?, ?, ?, ?, (SELECT reference_photo_key FROM checkpoints WHERE id = ?), ?)`,
				)
				.bind(
					uuidv7(),
					versionId,
					cp.name,
					cp.surfaceCategory,
					i + 1,
					cp.copyPhotoFrom ?? null,
					userId,
				),
		),
	]);
	return version;
}

export const templateRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		allow(c, READ);
		return c.json(await templateList(c.env.DB));
	})
	.post("/", async (c) => {
		allow(c, WRITE);
		const body = await readJson(c, templateInput);
		const db = c.env.DB;
		const user = c.get("user");
		const id = uuidv7();
		await db
			.prepare("INSERT INTO checkpoint_templates (id, name, created_by) VALUES (?, ?, ?)")
			.bind(id, body.name, user.id)
			.run();
		await insertTemplateVersion(db, id, user.id, body.checkpoints);
		await audit(c, {
			action: "checkpoint_template.created",
			entity: "checkpoint_template",
			entityId: id,
			diff: { name: body.name, version: 1, checkpoints: body.checkpoints.map((p) => p.name) },
		});
		return c.json((await templateList(db, id))[0], 201);
	})
	.post("/:id/versions", async (c) => {
		allow(c, WRITE);
		const body = await readJson(c, templateVersionInput);
		const db = c.env.DB;
		const id = c.req.param("id");
		const [current] = await templateList(db, id);
		if (!current) notFound("Plantilla");
		const known = new Set(current.checkpoints.map((p) => p.id));
		for (const cp of body.checkpoints) {
			if (cp.copyPhotoFrom && !known.has(cp.copyPhotoFrom)) {
				throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
					checkpoints: ["Solo se pueden conservar fotos de la versión vigente."],
				});
			}
		}
		const version = await insertTemplateVersion(db, id, c.get("user").id, body.checkpoints);
		await audit(c, {
			action: "checkpoint_template.version_published",
			entity: "checkpoint_template",
			entityId: id,
			diff: {
				from: { version: current.version, checkpoints: current.checkpoints.map((p) => p.name) },
				to: { version, checkpoints: body.checkpoints.map((p) => p.name) },
			},
		});
		return c.json((await templateList(db, id))[0], 201);
	})
	.patch("/:id", async (c) => rename(c, "checkpoint_templates", "checkpoint_template"))
	.post("/:id/archive", async (c) =>
		toggle(c, "checkpoint_templates", "checkpoint_template", false),
	)
	.post("/:id/restore", async (c) =>
		toggle(c, "checkpoint_templates", "checkpoint_template", true),
	);

async function rename(c: Context<AppEnv>, table: string, entity: string) {
	allow(c, WRITE);
	const { name } = await readJson(c, renameInput);
	const id = c.req.param("id") ?? "";
	const before = await c.env.DB.prepare(`SELECT name FROM ${table} WHERE id = ?`)
		.bind(id)
		.first<{ name: string }>();
	if (!before) notFound("Registro");
	await c.env.DB.prepare(`UPDATE ${table} SET name = ?, updated_at = ${NOW} WHERE id = ?`)
		.bind(name, id)
		.run();
	await audit(c, {
		action: `${entity}.updated`,
		entity,
		entityId: id,
		diff: { name: { from: before.name, to: name } },
	});
	return c.json({ id, name });
}

async function toggle(c: Context<AppEnv>, table: string, entity: string, active: boolean) {
	allow(c, WRITE);
	const id = c.req.param("id") ?? "";
	const result = await c.env.DB.prepare(
		`UPDATE ${table} SET active = ?, updated_at = ${NOW} WHERE id = ? AND active = ?`,
	)
		.bind(active ? 1 : 0, id, active ? 0 : 1)
		.run();
	if (result.meta.changes > 0) {
		await audit(c, {
			action: `${entity}.${active ? "restored" : "archived"}`,
			entity,
			entityId: id,
		});
	}
	return c.json({ id, active });
}

async function protocolList(db: D1Database, onlyId?: string) {
	const { results } = await db
		.prepare(
			`SELECT p.id, p.name, p.active, v.version, v.published_at AS publishedAt, v.steps_json AS stepsJson,
			v.is_example AS isExample,
			(SELECT COUNT(*) FROM asset_types a WHERE a.protocol_id = p.id AND a.active = 1) AS typeCount
			FROM protocols p
			LEFT JOIN protocol_versions v ON v.id = (
				SELECT id FROM protocol_versions WHERE protocol_id = p.id ORDER BY version DESC LIMIT 1)
			${onlyId ? "WHERE p.id = ?" : ""} ORDER BY p.name`,
		)
		.bind(...(onlyId ? [onlyId] : []))
		.all<{
			id: string;
			name: string;
			active: number;
			version: number | null;
			publishedAt: string | null;
			stepsJson: string | null;
			isExample: number | null;
			typeCount: number;
		}>();
	return results.map(({ stepsJson, active, isExample, ...p }) => ({
		...p,
		active: active === 1,
		isExample: isExample === 1,
		steps: stepsJson ? protocolStepsSchema.parse(JSON.parse(stepsJson)) : [],
	}));
}

async function insertProtocolVersion(
	db: D1Database,
	protocolId: string,
	userId: string,
	steps: unknown,
) {
	const version = await nextVersion(db, "protocol_versions", "protocol_id", protocolId);
	await db
		.prepare(
			`INSERT INTO protocol_versions (id, protocol_id, version, steps_json, published_at, created_by)
			VALUES (?, ?, ?, ?, ${NOW}, ?)`,
		)
		.bind(uuidv7(), protocolId, version, JSON.stringify(steps), userId)
		.run();
	return version;
}

export const protocolRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		allow(c, READ);
		return c.json(await protocolList(c.env.DB));
	})
	.post("/", async (c) => {
		allow(c, WRITE);
		const body = await readJson(c, protocolInput);
		const db = c.env.DB;
		const user = c.get("user");
		const id = uuidv7();
		await db
			.prepare("INSERT INTO protocols (id, name, created_by) VALUES (?, ?, ?)")
			.bind(id, body.name, user.id)
			.run();
		await insertProtocolVersion(db, id, user.id, body.steps);
		await audit(c, {
			action: "protocol.created",
			entity: "protocol",
			entityId: id,
			diff: { name: body.name, version: 1, steps: body.steps.map((s) => s.text) },
		});
		return c.json((await protocolList(db, id))[0], 201);
	})
	.post("/:id/versions", async (c) => {
		allow(c, WRITE);
		const body = await readJson(c, protocolVersionInput);
		const db = c.env.DB;
		const id = c.req.param("id");
		const [current] = await protocolList(db, id);
		if (!current) notFound("Protocolo");
		const version = await insertProtocolVersion(db, id, c.get("user").id, body.steps);
		await audit(c, {
			action: "protocol.version_published",
			entity: "protocol",
			entityId: id,
			diff: {
				from: { version: current.version, steps: current.steps.map((s) => s.text) },
				to: { version, steps: body.steps.map((s) => s.text) },
			},
		});
		return c.json((await protocolList(db, id))[0], 201);
	})
	.patch("/:id", async (c) => rename(c, "protocols", "protocol"))
	.post("/:id/archive", async (c) => toggle(c, "protocols", "protocol", false))
	.post("/:id/restore", async (c) => toggle(c, "protocols", "protocol", true));

/**
 * Foto de referencia de un punto de control (§4.1): dónde se pasa el hisopo.
 * Vive en R2 privado y solo se entrega a usuarios con sesión.
 */
export const checkpointPhotoRoutes = new Hono<AppEnv>()
	.put("/:id/reference-photo", async (c) => {
		allow(c, WRITE);
		const id = c.req.param("id");
		const type = (c.req.header("content-type") ?? "").split(";")[0]?.trim() ?? "";
		if (!(PHOTO_TYPES as readonly string[]).includes(type)) {
			throw new ApiError(
				415,
				"unsupported_media_type",
				"Formato no admitido",
				"Usa una foto WebP, JPEG o PNG.",
			);
		}
		const bytes = await c.req.arrayBuffer();
		if (bytes.byteLength === 0 || bytes.byteLength > PHOTO_MAX_BYTES) {
			throw new ApiError(
				413,
				"photo_too_large",
				"La foto es demasiado grande",
				"La foto debe pesar menos de 400 KB. La aplicación la reduce antes de enviarla; intenta de nuevo.",
			);
		}
		if (!matchesImageType(bytes, type)) {
			throw new ApiError(
				415,
				"unsupported_media_type",
				"El archivo no es una foto válida",
				"El contenido no corresponde al formato indicado. Toma la foto de nuevo.",
			);
		}
		const db = c.env.DB;
		const before = await db
			.prepare("SELECT reference_photo_key AS key FROM checkpoints WHERE id = ?")
			.bind(id)
			.first<{ key: string | null }>();
		if (!before) notFound("Punto de control");
		const digest = await crypto.subtle.digest("SHA-256", bytes);
		const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
		// La clave incluye el hash: versiones anteriores que compartían la foto la conservan intacta.
		const key = `checkpoints/${id}/${sha256}`;
		await c.env.FILES.put(key, bytes, {
			httpMetadata: { contentType: type },
			customMetadata: { sha256 },
		});
		await db
			.prepare(`UPDATE checkpoints SET reference_photo_key = ?, updated_at = ${NOW} WHERE id = ?`)
			.bind(key, id)
			.run();
		await audit(c, {
			action: "checkpoint.reference_photo_set",
			entity: "checkpoint",
			entityId: id,
			diff: { from: before.key, to: key, bytes: bytes.byteLength },
		});
		return c.json({ id, hasPhoto: true });
	})
	.get("/:id/reference-photo", async (c) => {
		const row = await c.env.DB.prepare(
			"SELECT reference_photo_key AS key FROM checkpoints WHERE id = ?",
		)
			.bind(c.req.param("id"))
			.first<{ key: string | null }>();
		if (!row?.key) notFound("Foto");
		const object = await c.env.FILES.get(row.key);
		if (!object) notFound("Foto");
		return new Response(object.body, {
			headers: {
				"content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
				"x-content-type-options": "nosniff",
			},
		});
	});
