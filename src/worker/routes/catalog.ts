import { type Context, Hono } from "hono";
import type { z } from "zod";
import type { RoleKey } from "../../../db/schema/people.ts";
import { uuidv7 } from "../../shared/ids.ts";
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
	siteInput,
	swabLotInput,
	unitInput,
	unitUpdate,
} from "../../shared/schemas/catalog-input.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { assetImportRoutes } from "./catalog-import.ts";
import { checkpointPhotoRoutes, protocolRoutes, templateRoutes } from "./catalog-versions.ts";

/** Quién lee y quién edita el catálogo (§2). La autorización se valida aquí, nunca en el cliente. */
export const CATALOG_READ: RoleKey[] = ["admin", "coordinator", "quality"];
const ADMIN: RoleKey[] = ["admin"];
const ADMIN_QUALITY: RoleKey[] = ["admin", "quality"];
const ADMIN_COORDINATOR: RoleKey[] = ["admin", "coordinator"];

type Row = Record<string, unknown>;
type D1 = D1Database;

const snake = (key: string) => key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Sedes que el usuario puede ver o editar con alguno de los roles; `null` = todas. */
export async function sitesInScope(
	db: D1,
	user: CurrentUser,
	allowed: RoleKey[],
): Promise<Set<string> | null> {
	const grants = user.roles.filter((g) => allowed.includes(g.role));
	if (grants.length === 0) return new Set();
	if (grants.some((g) => g.siteId === null && g.unitId === null)) return null;
	const sites = new Set(grants.flatMap((g) => (g.siteId ? [g.siteId] : [])));
	const unitIds = grants.flatMap((g) => (g.siteId === null && g.unitId ? [g.unitId] : []));
	if (unitIds.length > 0) {
		const { results } = await db
			.prepare(
				`SELECT DISTINCT f.site_id AS siteId FROM units u JOIN floors f ON f.id = u.floor_id
				WHERE u.id IN (${unitIds.map(() => "?").join(",")})`,
			)
			.bind(...unitIds)
			.all<{ siteId: string }>();
		for (const r of results) sites.add(r.siteId);
	}
	return sites;
}

function forbidden(): never {
	throw new ApiError(
		403,
		"forbidden",
		"No tiene permiso",
		"Su rol no permite realizar esta acción.",
	);
}

function hasRole(user: CurrentUser, allowed: RoleKey[]) {
	return user.roles.some((g) => allowed.includes(g.role));
}

/** Convierte los valores de un cuerpo validado en parámetros de D1. */
const toSql = (v: unknown) => (typeof v === "boolean" ? (v ? 1 : 0) : (v ?? null));

/** Traduce el choque de un índice único en un error del formulario. */
function uniqueConflict(error: unknown, field: string, message: string): never {
	if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) {
		throw new ApiError(409, "duplicate", "Ya existe", undefined, { [field]: [message] });
	}
	throw error;
}

interface ResourceDef<C extends z.ZodType, U extends z.ZodType> {
	/** Nombre de la entidad en la bitácora. */
	entity: string;
	table: string;
	create: C;
	update: U;
	writeRoles: RoleKey[];
	/** SELECT con alias en camelCase; debe exponer `t.` como la tabla y aceptar un WHERE. */
	select: string;
	orderBy: string;
	/** Columnas booleanas que se devuelven como `true`/`false`. */
	booleans?: string[];
	/** Expresión SQL con la sede de la fila `t`, para limitar por alcance. */
	siteOfRow?: string;
	/** Sede de un cuerpo nuevo o modificado (a partir de su padre). */
	siteOfBody?: (db: D1, body: Row, current: Row | null) => Promise<string | null>;
	/** Valores calculados en el servidor al crear. */
	defaults?: () => Row;
	/** Validaciones que dependen de otras filas. */
	check?: (db: D1, body: Row, current: Row | null) => Promise<void>;
	unique?: { field: string; message: string };
	/** Filtros permitidos por query string: nombre → expresión SQL con `?`. */
	filters?: Record<string, string>;
}

function normalize(def: { booleans?: string[] }, row: Row): Row {
	for (const key of def.booleans ?? []) if (key in row) row[key] = row[key] === 1;
	return row;
}

async function parentSite(db: D1, sql: string, id: unknown): Promise<string | null> {
	if (typeof id !== "string") return null;
	const row = await db.prepare(sql).bind(id).first<{ siteId: string }>();
	if (!row) throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {});
	return row.siteId;
}

/**
 * Rutas genéricas de una entidad del catálogo: listar, crear, editar,
 * archivar y restaurar (borrado lógico, §4.10). Todo cambio queda en la bitácora.
 */
function resource<C extends z.ZodType, U extends z.ZodType>(def: ResourceDef<C, U>) {
	const one = async (db: D1, id: string) => {
		const row = await db.prepare(`${def.select} WHERE t.id = ?`).bind(id).first<Row>();
		if (!row) throw new ApiError(404, "not_found", "Registro no encontrado");
		return normalize(def, row);
	};
	const ensureScope = async (db: D1, user: CurrentUser, siteId: string | null) => {
		if (!def.siteOfRow || siteId === null) return;
		const scope = await sitesInScope(db, user, def.writeRoles);
		if (scope !== null && !scope.has(siteId)) forbidden();
	};
	const rowSite = async (db: D1, id: string) => {
		if (!def.siteOfRow) return null;
		const r = await db
			.prepare(`SELECT ${def.siteOfRow} AS siteId FROM ${def.table} t WHERE t.id = ?`)
			.bind(id)
			.first<{ siteId: string | null }>();
		return r?.siteId ?? null;
	};
	const requireWrite = (user: CurrentUser) => {
		if (!hasRole(user, def.writeRoles)) forbidden();
	};

	return new Hono<AppEnv>()
		.get("/", async (c) => {
			const db = c.env.DB;
			const user = c.get("user");
			if (!hasRole(user, CATALOG_READ)) forbidden();
			const where: string[] = [];
			const params: unknown[] = [];
			if (c.req.query("includeArchived") !== "1") where.push("t.active = 1");
			for (const [key, expr] of Object.entries(def.filters ?? {})) {
				const value = c.req.query(key);
				if (value) {
					where.push(expr);
					params.push(value);
				}
			}
			if (def.siteOfRow) {
				const scope = await sitesInScope(db, user, CATALOG_READ);
				if (scope !== null) {
					if (scope.size === 0) return c.json([]);
					where.push(`${def.siteOfRow} IN (${[...scope].map(() => "?").join(",")})`);
					params.push(...scope);
				}
			}
			const sql = `${def.select}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY ${def.orderBy} LIMIT 2000`;
			const { results } = await db
				.prepare(sql)
				.bind(...params)
				.all<Row>();
			return c.json(results.map((r) => normalize(def, r)));
		})
		.post("/", async (c) => {
			const user = c.get("user");
			requireWrite(user);
			const db = c.env.DB;
			const body = (await readJson(c, def.create)) as Row;
			await ensureScope(db, user, (await def.siteOfBody?.(db, body, null)) ?? null);
			await def.check?.(db, body, null);
			const id = uuidv7();
			const values: Row = { ...def.defaults?.(), ...body };
			const keys = Object.keys(values).filter((k) => values[k] !== undefined);
			try {
				await db
					.prepare(
						`INSERT INTO ${def.table} (id, created_by, ${keys.map(snake).join(", ")})
						VALUES (?, ?, ${keys.map(() => "?").join(", ")})`,
					)
					.bind(id, user.id, ...keys.map((k) => toSql(values[k])))
					.run();
			} catch (error) {
				if (def.unique) uniqueConflict(error, def.unique.field, def.unique.message);
				throw error;
			}
			await audit(c, {
				action: `${def.entity}.created`,
				entity: def.entity,
				entityId: id,
				diff: body,
			});
			return c.json(await one(db, id), 201);
		})
		.patch("/:id", async (c) => {
			const user = c.get("user");
			requireWrite(user);
			const db = c.env.DB;
			const id = c.req.param("id");
			const before = await one(db, id);
			await ensureScope(db, user, await rowSite(db, id));
			const body = (await readJson(c, def.update)) as Row;
			const merged = { ...before, ...body };
			await ensureScope(db, user, (await def.siteOfBody?.(db, merged, before)) ?? null);
			await def.check?.(db, merged, before);
			const keys = Object.keys(body).filter((k) => body[k] !== undefined);
			if (keys.length > 0) {
				try {
					await db
						.prepare(
							`UPDATE ${def.table} SET ${keys.map((k) => `${snake(k)} = ?`).join(", ")}, updated_at = ${NOW} WHERE id = ?`,
						)
						.bind(...keys.map((k) => toSql(body[k])), id)
						.run();
				} catch (error) {
					if (def.unique) uniqueConflict(error, def.unique.field, def.unique.message);
					throw error;
				}
				await audit(c, {
					action: `${def.entity}.updated`,
					entity: def.entity,
					entityId: id,
					diff: Object.fromEntries(keys.map((k) => [k, { from: before[k] ?? null, to: body[k] }])),
				});
			}
			return c.json(await one(db, id));
		})
		.post("/:id/archive", async (c) => setActive(c, false))
		.post("/:id/restore", async (c) => setActive(c, true));

	async function setActive(c: Context<AppEnv>, active: boolean) {
		const user = c.get("user");
		requireWrite(user);
		const db = c.env.DB;
		const id = c.req.param("id") ?? "";
		const before = await one(db, id);
		await ensureScope(db, user, await rowSite(db, id));
		if (before.active !== active) {
			await db
				.prepare(`UPDATE ${def.table} SET active = ?, updated_at = ${NOW} WHERE id = ?`)
				.bind(active ? 1 : 0, id)
				.run();
			await audit(c, {
				action: `${def.entity}.${active ? "restored" : "archived"}`,
				entity: def.entity,
				entityId: id,
			});
		}
		return c.json(await one(db, id));
	}
}

const SITE_OF_FLOOR = "SELECT site_id AS siteId FROM floors WHERE id = ?";
const SITE_OF_UNIT =
	"SELECT f.site_id AS siteId FROM units u JOIN floors f ON f.id = u.floor_id WHERE u.id = ?";

function invalid(field: string, message: string): never {
	throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
		[field]: [message],
	});
}

async function mustExist(db: D1, table: string, id: unknown, field: string, message: string) {
	if (id == null) return null;
	const row = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(id).first<Row>();
	if (!row) invalid(field, message);
	return row;
}

const sites = resource({
	entity: "site",
	table: "sites",
	create: siteInput,
	update: siteInput.partial(),
	writeRoles: ADMIN,
	select: "SELECT t.id, t.name, t.address, t.active FROM sites t",
	orderBy: "t.name",
	booleans: ["active"],
	siteOfRow: "t.id",
	unique: { field: "name", message: "Ya existe una sede con ese nombre." },
});

const floors = resource({
	entity: "floor",
	table: "floors",
	create: floorInput,
	update: floorInput.partial(),
	writeRoles: ADMIN,
	select: "SELECT t.id, t.site_id AS siteId, t.name, t.building, t.level, t.active FROM floors t",
	orderBy: "t.site_id, t.level",
	booleans: ["active"],
	siteOfRow: "t.site_id",
	siteOfBody: async (db, body) => {
		await mustExist(db, "sites", body.siteId, "siteId", "La sede no existe.");
		return (body.siteId as string) ?? null;
	},
	filters: { siteId: "t.site_id = ?" },
});

const units = resource({
	entity: "unit",
	table: "units",
	create: unitInput,
	update: unitUpdate,
	writeRoles: ADMIN,
	select: `SELECT t.id, t.floor_id AS floorId, f.site_id AS siteId, t.name, t.risk_level AS riskLevel,
		t.window_start AS windowStart, t.window_end AS windowEnd, t.skip_sundays AS skipSundays,
		t.skip_holidays AS skipHolidays, t.active FROM units t JOIN floors f ON f.id = t.floor_id`,
	orderBy: "f.site_id, f.level, t.name",
	booleans: ["active", "skipSundays", "skipHolidays"],
	siteOfRow: "(SELECT site_id FROM floors WHERE id = t.floor_id)",
	siteOfBody: async (db, body) => {
		const site = await parentSite(db, SITE_OF_FLOOR, body.floorId).catch(() =>
			invalid("floorId", "El piso no existe."),
		);
		return site;
	},
	filters: { siteId: "f.site_id = ?" },
});

const assetTypes = resource({
	entity: "asset_type",
	table: "asset_types",
	create: assetTypeInput,
	update: assetTypeInput.partial(),
	writeRoles: ADMIN_QUALITY,
	select: `SELECT t.id, t.class, t.name, t.checkpoint_template_id AS checkpointTemplateId,
		t.protocol_id AS protocolId, t.standard_minutes AS standardMinutes,
		t.requires_biomed_check AS requiresBiomedCheck, t.active,
		(SELECT COUNT(*) FROM assets a WHERE a.asset_type_id = t.id AND a.active = 1) AS assetCount
		FROM asset_types t`,
	orderBy: "t.class DESC, t.name",
	booleans: ["active", "requiresBiomedCheck"],
	check: async (db, body, current) => {
		await mustExist(
			db,
			"checkpoint_templates",
			body.checkpointTemplateId,
			"checkpointTemplateId",
			"La plantilla no existe.",
		);
		await mustExist(db, "protocols", body.protocolId, "protocolId", "El protocolo no existe.");
		if (current && body.class !== current.class && Number(current.assetCount) > 0) {
			invalid("class", "No se puede cambiar la clase de un tipo que ya tiene activos.");
		}
	},
});

const assets = resource({
	entity: "asset",
	table: "assets",
	create: assetInput,
	update: assetUpdate,
	writeRoles: ADMIN,
	select: `SELECT t.id, t.class, t.asset_type_id AS assetTypeId, t.unit_id AS unitId, f.site_id AS siteId,
		t.code, t.name, t.qr_token AS qrToken, t.room_id AS roomId, r.code AS roomCode,
		t.room_kind AS roomKind, t.bed_count AS bedCount, t.serial, t.fixed_asset_number AS fixedAssetNumber,
		t.brand, t.model, t.criticality, t.status, t.isolation_flag AS isolationFlag, t.active,
		(SELECT COUNT(*) FROM assets e WHERE e.room_id = t.id AND e.active = 1) AS equipmentCount
		FROM assets t JOIN units u ON u.id = t.unit_id JOIN floors f ON f.id = u.floor_id
		LEFT JOIN assets r ON r.id = t.room_id`,
	orderBy: "t.class DESC, t.code",
	booleans: ["active", "isolationFlag"],
	siteOfRow:
		"(SELECT f2.site_id FROM units u2 JOIN floors f2 ON f2.id = u2.floor_id WHERE u2.id = t.unit_id)",
	siteOfBody: async (db, body) =>
		parentSite(db, SITE_OF_UNIT, body.unitId).catch(() =>
			invalid("unitId", "El servicio no existe."),
		),
	defaults: () => ({ qrToken: crypto.randomUUID() }),
	unique: { field: "code", message: "Ya existe un activo con ese código." },
	filters: {
		siteId: "f.site_id = ?",
		unitId: "t.unit_id = ?",
		class: "t.class = ?",
		roomId: "t.room_id = ?",
		qrToken: "t.qr_token = ?",
	},
	check: async (db, body, current) => {
		const type = await mustExist(
			db,
			"asset_types",
			body.assetTypeId,
			"assetTypeId",
			"El tipo de activo no existe.",
		);
		if (type && type.class !== body.class) {
			invalid("assetTypeId", "El tipo elegido no corresponde a la clase del activo.");
		}
		if (current && body.class !== current.class) {
			invalid("class", "No se puede cambiar la clase de un activo; cree uno nuevo.");
		}
		if (body.class === "room" && body.roomId)
			invalid("roomId", "Una habitación no se ubica en otra.");
		if (body.class === "equipment" && (body.roomKind != null || body.bedCount != null)) {
			invalid("roomKind", "Un equipo no tiene tipo de habitación ni camas.");
		}
		if (body.roomId) {
			const room = await mustExist(db, "assets", body.roomId, "roomId", "La habitación no existe.");
			if (room?.class !== "room") invalid("roomId", "Elija una habitación, no un equipo.");
			const [a, b] = await Promise.all([
				parentSite(db, SITE_OF_UNIT, room?.unit_id),
				parentSite(db, SITE_OF_UNIT, body.unitId),
			]);
			if (a !== b) invalid("roomId", "La habitación debe estar en la misma sede que el equipo.");
		}
	},
});

const products = resource({
	entity: "product",
	table: "products",
	create: productInput,
	update: productInput.partial(),
	writeRoles: ADMIN_QUALITY,
	select: `SELECT t.id, t.name, t.active_ingredient AS activeIngredient, t.concentration,
		t.contact_time_min AS contactTimeMin, t.sanitary_registration AS sanitaryRegistration,
		t.is_example AS isExample, t.active FROM products t`,
	orderBy: "t.name",
	booleans: ["active", "isExample"],
});

const luminometers = resource({
	entity: "luminometer",
	table: "luminometers",
	create: luminometerInput,
	update: luminometerInput.partial(),
	writeRoles: ADMIN_QUALITY,
	select: `SELECT t.id, t.brand, t.model, t.serial, t.last_verified_at AS lastVerifiedAt,
		t.verification_due_at AS verificationDueAt, t.active FROM luminometers t`,
	orderBy: "t.brand, t.serial",
	booleans: ["active"],
});

const swabLots = resource({
	entity: "swab_lot",
	table: "swab_lots",
	create: swabLotInput,
	update: swabLotInput.partial(),
	writeRoles: ADMIN_QUALITY,
	select: "SELECT t.id, t.brand, t.lot, t.expires_at AS expiresAt, t.active FROM swab_lots t",
	orderBy: "t.expires_at DESC",
	booleans: ["active"],
});

const crews = resource({
	entity: "crew",
	table: "crews",
	create: crewInput,
	update: crewUpdate,
	writeRoles: ADMIN_COORDINATOR,
	select: `SELECT t.id, t.name, t.site_id AS siteId, t.shift, t.shift_start AS shiftStart,
		t.shift_end AS shiftEnd, t.work_days AS workDays, t.capacity_minutes AS capacityMinutes, t.active,
		(SELECT group_concat(m.user_id) FROM crew_members m WHERE m.crew_id = t.id) AS memberIds
		FROM crews t`,
	orderBy: "t.name",
	booleans: ["active"],
	siteOfRow: "t.site_id",
	siteOfBody: async (db, body) => {
		await mustExist(db, "sites", body.siteId, "siteId", "La sede no existe.");
		return (body.siteId as string) ?? null;
	},
	filters: { siteId: "t.site_id = ?" },
});

/** Personas que pueden integrar una cuadrilla: usuarios activos con rol de operario. */
const crewMembers = new Hono<AppEnv>()
	.get("/candidates", async (c) => {
		if (!hasRole(c.get("user"), CATALOG_READ)) forbidden();
		const { results } = await c.env.DB.prepare(
			`SELECT DISTINCT u.id, u.full_name AS fullName FROM users u
			JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
			WHERE u.active = 1 AND r.key = 'operator' ORDER BY u.full_name`,
		).all();
		return c.json(results);
	})
	.put("/:id/members", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, ADMIN_COORDINATOR)) forbidden();
		const db = c.env.DB;
		const id = c.req.param("id");
		const crew = await db
			.prepare("SELECT site_id AS siteId FROM crews WHERE id = ?")
			.bind(id)
			.first<{ siteId: string }>();
		if (!crew) throw new ApiError(404, "not_found", "Cuadrilla no encontrada");
		const scope = await sitesInScope(db, user, ADMIN_COORDINATOR);
		if (scope !== null && !scope.has(crew.siteId)) forbidden();
		const { userIds } = await readJson(c, crewMembersInput);
		const unique = [...new Set(userIds)];
		if (unique.length > 0) {
			const { results } = await db
				.prepare(
					`SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id
					JOIN roles r ON r.id = ur.role_id
					WHERE u.active = 1 AND r.key = 'operator' AND u.id IN (${unique.map(() => "?").join(",")})`,
				)
				.bind(...unique)
				.all<{ id: string }>();
			if (results.length !== unique.length) {
				invalid(
					"userIds",
					"Solo personas activas con rol de operario pueden integrar una cuadrilla.",
				);
			}
		}
		const before = await db
			.prepare("SELECT user_id AS id FROM crew_members WHERE crew_id = ?")
			.bind(id)
			.all<{ id: string }>();
		await db.batch([
			db.prepare("DELETE FROM crew_members WHERE crew_id = ?").bind(id),
			...unique.map((u) =>
				db.prepare("INSERT INTO crew_members (crew_id, user_id) VALUES (?, ?)").bind(id, u),
			),
		]);
		await audit(c, {
			action: "crew.members_changed",
			entity: "crew",
			entityId: id,
			diff: { from: before.results.map((r) => r.id), to: unique },
		});
		return c.json({ memberIds: unique });
	});

/** Catálogo maestro (§4.1) bajo `/api/v1/catalog`. */
export const catalogRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.route("/sites", sites)
	.route("/floors", floors)
	.route("/units", units)
	.route("/asset-types", assetTypes)
	.route("/assets/import", assetImportRoutes)
	.route("/assets", assets)
	.route("/products", products)
	.route("/luminometers", luminometers)
	.route("/swab-lots", swabLots)
	.route("/crews", crewMembers)
	.route("/crews", crews)
	.route("/checkpoint-templates", templateRoutes)
	.route("/protocols", protocolRoutes)
	.route("/checkpoints", checkpointPhotoRoutes);
