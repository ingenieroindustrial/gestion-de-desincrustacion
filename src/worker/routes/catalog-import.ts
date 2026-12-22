import { Hono } from "hono";
import {
	type AssetImportRequest,
	type AssetImportRow,
	assetImportRequestSchema,
	duplicateCodeErrors,
	type ImportRowResult,
	normalizeSite,
	normalizeText,
} from "../../shared/catalog-import.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { assetInput } from "../../shared/schemas/catalog-input.ts";
import { audit } from "../audit.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";

type D1 = D1Database;

interface UnitRef {
	id: string;
	siteId: string;
	siteName: string;
}
interface ExistingAsset {
	id: string;
	code: string;
	class: "room" | "equipment";
	siteId: string;
	assetTypeId: string;
	unitId: string;
	name: string;
	roomId: string | null;
	roomKind: string | null;
	bedCount: number | null;
	serial: string | null;
	fixedAssetNumber: string | null;
	brand: string | null;
	model: string | null;
	criticality: string | null;
	active: number;
}

/** Campos que la importación escribe, en el orden de las columnas de `assets`. */
const FIELDS = [
	"assetTypeId",
	"unitId",
	"name",
	"roomId",
	"roomKind",
	"bedCount",
	"serial",
	"fixedAssetNumber",
	"brand",
	"model",
	"criticality",
] as const;
type Field = (typeof FIELDS)[number];
const COLUMN: Record<Field, string> = {
	assetTypeId: "asset_type_id",
	unitId: "unit_id",
	name: "name",
	roomId: "room_id",
	roomKind: "room_kind",
	bedCount: "bed_count",
	serial: "serial",
	fixedAssetNumber: "fixed_asset_number",
	brand: "brand",
	model: "model",
	criticality: "criticality",
};

const ASSET_SELECT = `SELECT a.id, a.code, a.class, f.site_id AS siteId, a.asset_type_id AS assetTypeId,
	a.unit_id AS unitId, a.name, a.room_id AS roomId, a.room_kind AS roomKind, a.bed_count AS bedCount,
	a.serial, a.fixed_asset_number AS fixedAssetNumber, a.brand, a.model, a.criticality, a.active
	FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
	WHERE a.code IN (SELECT value FROM json_each(?))`;

interface Plan {
	result: ImportRowResult;
	write?: { id: string; existing: ExistingAsset | null; values: Record<Field, unknown> };
}

/**
 * Resuelve un tramo contra el catálogo. Una sola consulta por tabla de referencia
 * y una para los activos del tramo, para no pasar de 10 ms de CPU ni de `rows_read`.
 */
async function planChunk(
	db: D1,
	body: AssetImportRequest,
	scope: Set<string> | null,
): Promise<Plan[]> {
	const codes = new Set<string>();
	for (const r of body.rows) {
		if (r.code) codes.add(r.code);
		if (r.room) codes.add(r.room);
	}
	const [types, units, assets] = await Promise.all([
		db
			.prepare("SELECT id, name, class FROM asset_types WHERE active = 1")
			.all<{ id: string; name: string; class: string }>(),
		db
			.prepare(
				`SELECT u.id, u.name, f.site_id AS siteId, s.name AS siteName FROM units u
				JOIN floors f ON f.id = u.floor_id JOIN sites s ON s.id = f.site_id
				WHERE u.active = 1 AND s.active = 1`,
			)
			.all<UnitRef & { name: string }>(),
		db
			.prepare(ASSET_SELECT)
			.bind(JSON.stringify([...codes]))
			.all<ExistingAsset>(),
	]);
	const typeByName = new Map(types.results.map((t) => [normalizeText(t.name), t]));
	const unitByKey = new Map(
		units.results.map((u) => [`${normalizeSite(u.siteName)}|${normalizeText(u.name)}`, u]),
	);
	const sites = new Set(units.results.map((u) => normalizeSite(u.siteName)));
	const assetByCode = new Map(assets.results.map((a) => [a.code, a]));
	const fileRooms = new Map(body.fileRooms.map((r) => [r.code, normalizeSite(r.site)]));
	const duplicates = duplicateCodeErrors(body.rows);

	return body.rows.map((r) => planRow(r));

	function planRow(r: AssetImportRow): Plan {
		const errors: string[] = [];
		const fail = (): Plan => ({
			result: { row: r.row, code: r.code, action: "error", errors },
		});
		const dup = duplicates.get(r.row);
		if (dup) errors.push(dup);

		const type = typeByName.get(normalizeText(r.assetType));
		if (r.assetType && !type)
			errors.push(`El tipo de activo «${r.assetType}» no existe en el catálogo.`);
		else if (type && r.class && type.class !== r.class) {
			errors.push(
				`El tipo «${type.name}» es de ${type.class === "room" ? "habitaciones" : "equipos"}; revisa la clase.`,
			);
		}

		const siteKey = normalizeSite(r.site);
		const unit = unitByKey.get(`${siteKey}|${normalizeText(r.unit)}`);
		if (r.site && !sites.has(siteKey)) errors.push(`La sede «${r.site}» no existe.`);
		else if (r.unit && !unit)
			errors.push(`El servicio «${r.unit}» no existe en la sede ${r.site}.`);
		if (unit && scope !== null && !scope.has(unit.siteId)) {
			errors.push(`No tienes permiso para editar activos de ${unit.siteName}.`);
		}

		const existing = r.code ? (assetByCode.get(r.code) ?? null) : null;
		if (existing && r.class && existing.class !== r.class) {
			errors.push(
				`El código ${r.code} ya existe como ${existing.class === "room" ? "habitación" : "equipo"}; la clase no se puede cambiar.`,
			);
		}
		if (existing && scope !== null && !scope.has(existing.siteId)) {
			errors.push(`El código ${r.code} pertenece a otra sede.`);
		}

		let roomId: string | null = null;
		if (r.class === "room") {
			if (r.room)
				errors.push("Una habitación no se ubica en otra: deja vacía la columna Habitación.");
		} else if (r.class === "equipment") {
			if (r.roomKind || r.bedCount !== null)
				errors.push("Un equipo no lleva tipo de habitación ni camas.");
			if (r.room) {
				const room = assetByCode.get(r.room);
				const inFile = fileRooms.get(r.room);
				if (room) {
					if (room.class !== "room")
						errors.push(`El código ${r.room} es un equipo, no una habitación.`);
					else if (unit && room.siteId !== unit.siteId)
						errors.push(`La habitación ${r.room} está en otra sede.`);
					else roomId = room.id;
				} else if (inFile === undefined) {
					errors.push(`La habitación ${r.room} no existe en el catálogo ni en el archivo.`);
				} else if (inFile !== siteKey) {
					errors.push(`La habitación ${r.room} está en otra sede.`);
				}
			}
		}

		const parsed = assetInput.safeParse({
			class: r.class ?? undefined,
			assetTypeId: type?.id ?? "-",
			unitId: unit?.id ?? "-",
			code: r.code,
			name: r.name,
			roomKind: r.roomKind,
			bedCount: r.bedCount,
			serial: r.serial,
			fixedAssetNumber: r.fixedAssetNumber,
			brand: r.brand,
			model: r.model,
			criticality: r.criticality,
		});
		if (!parsed.success) {
			for (const issue of parsed.error.issues) {
				const field = String(issue.path[0] ?? "");
				// La clase y las referencias ya tienen su propio mensaje.
				if (["class", "assetTypeId", "unitId"].includes(field)) continue;
				const label = field === "code" ? "Código" : field === "name" ? "Nombre" : field;
				const msg = `${label}: ${issue.message}`;
				if (!errors.includes(msg)) errors.push(msg);
			}
		}
		if (errors.length > 0 || !parsed.success || !type || !unit || !r.class) return fail();

		const v = parsed.data;
		const values: Record<Field, unknown> = {
			assetTypeId: type.id,
			unitId: unit.id,
			name: v.name,
			roomId,
			roomKind: v.roomKind ?? null,
			bedCount: v.bedCount ?? null,
			serial: v.serial ?? null,
			fixedAssetNumber: v.fixedAssetNumber ?? null,
			brand: v.brand ?? null,
			model: v.model ?? null,
			criticality: v.criticality ?? null,
		};
		// Un equipo cuya habitación viene en el archivo se ubica al confirmar, cuando ya existe.
		if (r.class === "equipment" && r.room && !roomId) values.roomId = undefined;

		if (existing) {
			const changed = FIELDS.some(
				(f) => values[f] !== undefined && (values[f] ?? null) !== (existing[f] ?? null),
			);
			if (!changed && existing.active === 1) {
				return { result: { row: r.row, code: r.code, action: "unchanged", errors } };
			}
			return {
				result: { row: r.row, code: r.code, action: "update", errors },
				write: { id: existing.id, existing, values },
			};
		}
		return {
			result: { row: r.row, code: r.code, action: "create", errors },
			write: { id: uuidv7(), existing: null, values },
		};
	}
}

function requireAdmin(user: CurrentUser) {
	if (!user.roles.some((g) => g.role === "admin")) {
		throw new ApiError(
			403,
			"forbidden",
			"No tienes permiso",
			"Solo el Administrador importa activos.",
		);
	}
}

/** Sedes donde el usuario administra; `null` = todas. */
function adminScope(user: CurrentUser): Set<string> | null {
	const grants = user.roles.filter((g) => g.role === "admin");
	if (grants.some((g) => g.siteId === null)) return null;
	return new Set(grants.flatMap((g) => (g.siteId ? [g.siteId] : [])));
}

/**
 * Importación de activos por tramos (§4.1): `validate` no escribe nada; `commit`
 * vuelve a validar y escribe el tramo completo o nada.
 */
export const assetImportRoutes = new Hono<AppEnv>()
	.post("/validate", async (c) => {
		const user = c.get("user");
		requireAdmin(user);
		const body = await readJson(c, assetImportRequestSchema);
		const plans = await planChunk(c.env.DB, body, adminScope(user));
		return c.json({ rows: plans.map((p) => p.result) });
	})
	.post("/commit", async (c) => {
		const user = c.get("user");
		requireAdmin(user);
		const body = await readJson(c, assetImportRequestSchema);
		// Al confirmar, toda habitación referida ya debe existir: las del archivo van en tramos anteriores.
		const plans = await planChunk(c.env.DB, { ...body, fileRooms: [] }, adminScope(user));
		const rows = plans.map((p) => p.result);
		if (rows.some((r) => r.action === "error")) {
			return c.json(
				{
					type: "about:blank",
					title: "Hay filas por corregir",
					status: 422,
					code: "import_rows_invalid",
					detail: "No se importó ninguna fila de este tramo.",
					rows,
					...(c.get("requestId") ? { requestId: c.get("requestId") } : {}),
				},
				422,
				{ "content-type": "application/problem+json" },
			);
		}
		const db = c.env.DB;
		const statements: D1PreparedStatement[] = [];
		for (const p of plans) {
			if (!p.write) continue;
			const fields = FIELDS.filter((f) => p.write?.values[f] !== undefined);
			const params = fields.map((f) => p.write?.values[f] ?? null);
			if (p.write.existing) {
				statements.push(
					db
						.prepare(
							`UPDATE assets SET ${fields.map((f) => `${COLUMN[f]} = ?`).join(", ")}, active = 1,
							updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
						)
						.bind(...params, p.write.id),
				);
			} else {
				statements.push(
					db
						.prepare(
							`INSERT INTO assets (id, class, code, qr_token, created_by, ${fields.map((f) => COLUMN[f]).join(", ")})
							VALUES (?, ?, ?, ?, ?, ${fields.map(() => "?").join(", ")})`,
						)
						.bind(
							p.write.id,
							body.rows.find((r) => r.row === p.result.row)?.class,
							p.result.code,
							crypto.randomUUID(),
							user.id,
							...params,
						),
				);
			}
		}
		if (statements.length > 0) await db.batch(statements);
		const count = (action: string) => rows.filter((r) => r.action === action).length;
		const summary = {
			created: count("create"),
			updated: count("update"),
			unchanged: count("unchanged"),
		};
		if (statements.length > 0) {
			await audit(c, {
				action: "asset.imported",
				entity: "asset",
				entityId: uuidv7(),
				diff: {
					...summary,
					created: rows.filter((r) => r.action === "create").map((r) => r.code),
					updated: rows.filter((r) => r.action === "update").map((r) => r.code),
				},
			});
		}
		return c.json({ rows, ...summary });
	});
