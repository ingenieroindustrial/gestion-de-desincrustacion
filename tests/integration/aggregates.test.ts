import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { rebuildDailySql } from "../../src/shared/kpi/aggregate.ts";
import { recomputeDirtyKpis } from "../../src/worker/jobs/kpi.ts";
import { createUser } from "./helpers.ts";

async function run(sql: string, ...params: unknown[]) {
	return env.DB.prepare(sql)
		.bind(...params)
		.run();
}
async function daily(metric: string) {
	const { results } = await env.DB.prepare(
		"SELECT date, unit_id AS unit, numerator AS num, denominator AS den FROM kpi_daily WHERE metric_key = ? ORDER BY date, unit_id",
	)
		.bind(metric)
		.all<{ date: string; unit: string; num: number; den: number }>();
	return results;
}

const order = `INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status, done_at, versions_snapshot_json)
	VALUES (?1, ?1, 'a1', 'scheduled', ?2, ?2 || 'T12:00:00Z', ?2 || 'T22:00:00Z', ?3, ?4, '{}')`;
let userId = "";

beforeAll(async () => {
	await run("INSERT INTO sites (id, name) VALUES ('s', 'Sede')");
	await run("INSERT INTO floors (id, site_id, name, level) VALUES ('f', 's', 'Piso 1', 1)");
	await run(
		"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('u1', 'f', 'Urgencias', 'critical'), ('u2', 'f', 'UCI', 'critical')",
	);
	await run(
		"INSERT INTO asset_types (id, class, name, standard_minutes) VALUES ('t', 'room', 'Cubículo', 30)",
	);
	await run(
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES ('a1', 'room', 't', 'u1', 'H1', 'Hab 1', 'q1'), ('a2', 'room', 't', 'u2', 'H2', 'Hab 2', 'q2')",
	);
	userId = await createUser({
		username: "bio",
		password: "Biomedica-Clave-1",
		roles: ["biomedical"],
	});
});

describe("agregados diarios (ADR 0024)", () => {
	it("marca el día y servicio de cada cambio y recalcula solo lo marcado", async () => {
		await run(order, "w1", "2026-11-02", "closed", "2026-11-02T20:00:00Z");
		await run(order, "w2", "2026-11-02", "scheduled", null);
		// Cuenta el día en que se realizó (ADR 0046): el 4 a las 7 p. m. de Bogotá (ya es 5 en UTC): un día tarde.
		await run(order, "w3", "2026-11-03", "done", "2026-11-05T00:00:00Z");
		const dirty = await env.DB.prepare("SELECT date, unit_id FROM kpi_dirty ORDER BY date").all();
		expect(dirty.results).toEqual([
			{ date: "2026-11-02", unit_id: "u1" },
			{ date: "2026-11-04", unit_id: "u1" },
		]);

		expect(await recomputeDirtyKpis(env.DB, 50)).toEqual({ processed: 2, pending: 0 });
		expect(await daily("program_compliance")).toEqual([
			{ date: "2026-11-02", unit: "u1", num: 1, den: 2 },
			{ date: "2026-11-04", unit: "u1", num: 1, den: 1 },
		]);
		expect(await daily("timeliness")).toEqual([
			{ date: "2026-11-02", unit: "u1", num: 1, den: 1 },
			{ date: "2026-11-04", unit: "u1", num: 0, den: 1 },
		]);

		// Marcar w2 como realizada solo marca el 2 de noviembre.
		await run(
			"UPDATE work_orders SET status = 'done', done_at = '2026-11-02T21:00:00Z' WHERE id = 'w2'",
		);
		expect(await recomputeDirtyKpis(env.DB, 50)).toEqual({ processed: 1, pending: 0 });
		expect((await daily("program_compliance"))[0]).toEqual({
			date: "2026-11-02",
			unit: "u1",
			num: 2,
			den: 2,
		});
		expect((await daily("signed_rounds"))[0]).toMatchObject({ num: 1, den: 2 });
	});

	it("lo pendiente cuenta en su fecha límite y pasa al día en que se realiza", async () => {
		await run(order, "ef1", "2026-12-10", "scheduled", null);
		await recomputeDirtyKpis(env.DB, 50);
		expect((await daily("program_compliance")).at(-1)).toMatchObject({
			date: "2026-12-10",
			num: 0,
			den: 1,
		});
		await run(
			"UPDATE work_orders SET status = 'done', done_at = '2026-11-20T15:00:00.000Z' WHERE id = 'ef1'",
		);
		expect(await recomputeDirtyKpis(env.DB, 50)).toEqual({ processed: 2, pending: 0 });
		expect((await daily("program_compliance")).at(-1)).toMatchObject({
			date: "2026-11-20",
			num: 1,
			den: 1,
		});
		await run("UPDATE work_orders SET cancel_reason = 'batch_undone', staged = 1 WHERE id = 'ef1'");
		await recomputeDirtyKpis(env.DB, 50);
	});

	it("cuenta las mediciones de la ronda y marca el servicio anterior y el nuevo al mover la OD", async () => {
		await run(
			`INSERT INTO rounds (id, work_order_id, round_date, specific_location, filled_by, captured_at, received_at)
			VALUES ('o1', 'w1', '2026-11-02', 'Hab 1', ?1, '2026-11-02T15:00:00Z', '2026-11-02T15:00:00Z')`,
			userId,
		);
		const reading = `INSERT INTO round_readings (id, round_id, sort_order, surface, rlu, meets, retest_rlu, retest_meets, third_rlu, third_meets)
			VALUES (?, 'o1', ?, ?, ?, ?, ?, ?, ?, ?)`;
		await run(reading, "r1", 0, "Baranda", 900, 0, 90, 0, 40, 1);
		await run(reading, "r2", 1, "Manija", 30, 1, null, null, null, null);
		await run(reading, "r3", 2, "Grifería", 700, 0, 500, 0, 400, 0);
		await run("UPDATE rounds SET updated_at = '2026-11-02T15:01:00Z' WHERE id = 'o1'");
		await recomputeDirtyKpis(env.DB, 50);
		expect((await daily("atp_first_pass"))[0]).toEqual({
			date: "2026-11-02",
			unit: "u1",
			num: 0,
			den: 1,
		});
		expect((await daily("checkpoint_pass"))[0]).toMatchObject({ num: 2, den: 3 });

		await run("UPDATE work_orders SET asset_id = 'a2' WHERE id = 'w3'");
		const dirty = await env.DB.prepare("SELECT unit_id FROM kpi_dirty ORDER BY unit_id").all();
		expect(dirty.results).toEqual([{ unit_id: "u1" }, { unit_id: "u2" }]);
		await recomputeDirtyKpis(env.DB, 50);
		expect((await daily("program_compliance")).map((r) => r.unit)).toEqual(["u1", "u2"]);
	});

	it("respeta el límite por ciclo y deja el resto pendiente", async () => {
		for (let i = 0; i < 3; i++) await run(order, `x${i}`, `2026-10-0${i + 1}`, "scheduled", null);
		expect(await recomputeDirtyKpis(env.DB, 2)).toEqual({ processed: 2, pending: 1 });
		expect(await recomputeDirtyKpis(env.DB, 2)).toEqual({ processed: 1, pending: 0 });
	});

	it("la reconstrucción completa coincide con la incremental y omite lotes deshechos o en preparación", async () => {
		await run(order, "z1", "2026-11-02", "cancelled", null);
		await run("UPDATE work_orders SET cancel_reason = 'batch_undone' WHERE id = 'z1'");
		await run(order, "z2", "2026-11-02", "scheduled", null);
		await run("UPDATE work_orders SET staged = 1 WHERE id = 'z2'");
		await recomputeDirtyKpis(env.DB, 50);
		const incremental = await env.DB.prepare(
			"SELECT * FROM kpi_daily ORDER BY date, unit_id, metric_key",
		).all();
		await env.DB.batch([
			env.DB.prepare("DELETE FROM kpi_daily"),
			env.DB.prepare(rebuildDailySql("all")),
		]);
		const full = await env.DB.prepare(
			"SELECT * FROM kpi_daily ORDER BY date, unit_id, metric_key",
		).all();
		expect(full.results).toEqual(incremental.results);
		const second = (await daily("program_compliance")).find(
			(r) => r.date === "2026-11-02" && r.unit === "u1",
		);
		expect(second).toMatchObject({ num: 2, den: 2 });
	});

	it("una que pasó al ciclo siguiente cuenta como no realizada; una cancelada con motivo, no", async () => {
		await run(order, "c1", "2026-09-01", "cancelled", null);
		await run(order, "c2", "2026-09-01", "cancelled", null);
		await run("UPDATE work_orders SET cancel_reason = 'carried_over' WHERE id = 'c1'");
		await run("UPDATE work_orders SET cancel_reason = 'Obra' WHERE id = 'c2'");
		await recomputeDirtyKpis(env.DB, 50);
		expect((await daily("program_compliance"))[0]).toEqual({
			date: "2026-09-01",
			unit: "u1",
			num: 0,
			den: 1,
		});
	});
});
