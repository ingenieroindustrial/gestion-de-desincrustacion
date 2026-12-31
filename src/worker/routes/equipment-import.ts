import { Hono } from "hono";
import { normalizeText } from "../../shared/catalog-import.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { groupMatcher, sameNameGroup } from "../../shared/round/area-equipment.ts";
import { equipmentGroupsImport } from "../../shared/schemas/catalog-input.ts";
import { audit } from "../audit.ts";
import type { AppEnv } from "../env.ts";
import { requireAny } from "../http/access.ts";
import { readJson } from "../http/problem.ts";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

interface AreaRow {
	id: string;
	code: string;
	name: string;
	class: "room" | "equipment";
	typeName: string;
	unitName: string;
	groupId: string | null;
}

/**
 * Carga los equipos por área desde el Excel (ADR 0048). Un grupo que ya existe se actualiza; ninguno
 * se borra. Las áreas que aún no tienen grupo se asocian por su nombre. Las ya asociadas solo cambian si
 * el archivo trae un grupo que se llama igual que el área (ADR 0052).
 */
export const equipmentImportRoutes = new Hono<AppEnv>().post("/", async (c) => {
	const user = c.get("user");
	requireAny(user, ["admin"]);
	const { groups } = await readJson(c, equipmentGroupsImport);
	const db = c.env.DB;
	const [stored, areas] = await db.batch([
		db.prepare("SELECT id, name, active FROM equipment_groups"),
		db.prepare(
			`SELECT a.id, a.code, a.name, a.class, a.equipment_group_id AS groupId, t.name AS typeName, u.name AS unitName
			FROM assets a JOIN asset_types t ON t.id = a.asset_type_id JOIN units u ON u.id = a.unit_id
			WHERE a.active = 1 AND a.room_id IS NULL ORDER BY a.code`,
		),
	]);
	const known = new Map(
		((stored?.results ?? []) as { id: string; name: string; active: number }[]).map((g) => [
			normalizeText(g.name),
			g,
		]),
	);
	const statements: D1PreparedStatement[] = [];
	let created = 0;
	const ids = new Map<string, string>();
	for (const g of groups) {
		const key = normalizeText(g.name);
		if (ids.has(key)) continue;
		const current = known.get(key);
		const id = current?.id ?? uuidv7();
		ids.set(key, id);
		if (current)
			statements.push(
				db
					.prepare(
						`UPDATE equipment_groups SET equipment = ?, active = 1, updated_at = ${NOW} WHERE id = ?`,
					)
					.bind(JSON.stringify(g.equipment), id),
			);
		else {
			created++;
			statements.push(
				db
					.prepare(
						"INSERT INTO equipment_groups (id, name, equipment, created_by) VALUES (?, ?, ?, ?)",
					)
					.bind(id, g.name, JSON.stringify(g.equipment), user.id),
			);
		}
	}
	// También valen los grupos creados a mano que el archivo no trae.
	const matchable = [
		...groups.map((g) => ({ id: ids.get(normalizeText(g.name)) as string, name: g.name })),
		...[...known.values()].filter((g) => g.active === 1 && !ids.has(normalizeText(g.name))),
	];
	const match = groupMatcher(matchable);
	const own = sameNameGroup(matchable.slice(0, groups.length));
	const assigned = new Map<string, string[]>();
	const pending: Pick<AreaRow, "id" | "code" | "name" | "unitName">[] = [];
	for (const area of (areas?.results ?? []) as unknown as AreaRow[]) {
		const exact = own(area.name);
		if (area.groupId && (!exact || exact.id === area.groupId)) continue;
		const group = exact ?? match(area);
		if (group) assigned.set(group.id, [...(assigned.get(group.id) ?? []), area.id]);
		// Un equipo sin grupo se revisa a sí mismo; un espacio sin grupo empezaría vacío.
		else if (area.class === "room")
			pending.push({ id: area.id, code: area.code, name: area.name, unitName: area.unitName });
	}
	for (const [groupId, areaIds] of assigned)
		statements.push(
			db
				.prepare(
					`UPDATE assets SET equipment_group_id = ?, updated_at = ${NOW} WHERE id IN (SELECT value FROM json_each(?))`,
				)
				.bind(groupId, JSON.stringify(areaIds)),
		);
	await db.batch(statements);
	const result = {
		created,
		updated: ids.size - created,
		assigned: [...assigned.values()].reduce((n, list) => n + list.length, 0),
	};
	await audit(c, {
		action: "equipment_group.imported",
		entity: "equipment_group",
		entityId: "import",
		diff: { ...result, pending: pending.length },
	});
	return c.json({ ...result, pending });
});
