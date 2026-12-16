import { env } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";

const EXPECTED_TABLES = [
	"sites",
	"units",
	"assets",
	"threshold_sets",
	"users",
	"user_roles",
	"work_orders",
	"executions",
	"atp_readings",
	"audit_log",
	"settings",
	"kpi_daily",
];

describe("migraciones D1", () => {
	it("crea las tablas principales", async () => {
		const { results } = await env.DB.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		).all<{ name: string }>();
		const names = results.map((row) => row.name);
		for (const table of EXPECTED_TABLES) expect(names).toContain(table);
	});

	it("impide modificar o borrar la bitácora de auditoría", async () => {
		await env.DB.prepare(
			"INSERT INTO audit_log (id, action, entity, entity_id, at) VALUES ('a1', 'test', 'x', 'y', '2026-12-16T00:00:00Z')",
		).run();
		await expect(
			env.DB.prepare("UPDATE audit_log SET action = 'otra' WHERE id = 'a1'").run(),
		).rejects.toThrow();
		await expect(env.DB.prepare("DELETE FROM audit_log WHERE id = 'a1'").run()).rejects.toThrow();
	});
});
