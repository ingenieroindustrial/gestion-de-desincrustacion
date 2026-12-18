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

const order = `INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status, closed_at, versions_snapshot_json)
	VALUES (?, ?, 'a1', 'scheduled', ?, ?, ?, ?, ?, '{}')`;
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
	await run("INSERT INTO checkpoint_templates (id, name) VALUES ('ct', 'Hab')");
	await run(
		"INSERT INTO checkpoint_template_versions (id, template_id, version) VALUES ('cv', 'ct', 1)",
	);
	await run(
		"INSERT INTO checkpoints (id, template_version_id, name, surface_category, sort_order) VALUES ('cp', 'cv', 'Baranda', 'high_touch', 1)",
	);
	await run(
		"INSERT INTO threshold_sets (id, luminometer_model, surface_category, pass_max, version, effective_from) VALUES ('th', 'M', 'high_touch', 250, 1, '2026-01-01')",
	);
	await run("INSERT INTO luminometers (id, brand, model, serial) VALUES ('l', 'N', 'M', 'S1')");
	await run(
		"INSERT INTO swab_lots (id, brand, lot, expires_at) VALUES ('sl', 'N', 'L', '2099-01-01')",
	);
	userId = await createUser({
		username: "bio",
		password: "Biomedica-Clave-1",
		roles: ["biomedical"],
	});
});

describe("agregados diarios (ADR 0024)", () => {
	it("marca el día y servicio de cada cambio y recalcula solo lo marcado", async () => {
		await run(
			order,
			"w1",
			"D-1",
			"2026-11-02",
			"2026-11-02T12:00:00Z",
			"2026-11-02T22:00:00Z",
			"closed",
			"2026-11-02T20:00:00Z",
		);
		await run(
			order,
			"w2",
			"D-2",
			"2026-11-02",
			"2026-11-02T12:00:00Z",
			"2026-11-02T22:00:00Z",
			"assigned",
			null,
		);
		await run(
			order,
			"w3",
			"D-3",
			"2026-11-03",
			"2026-11-03T12:00:00Z",
			"2026-11-03T22:00:00Z",
			"closed",
			"2026-11-04T09:00:00Z",
		);
		const dirty = await env.DB.prepare("SELECT date, unit_id FROM kpi_dirty ORDER BY date").all();
		expect(dirty.results).toEqual([
			{ date: "2026-11-02", unit_id: "u1" },
			{ date: "2026-11-03", unit_id: "u1" },
		]);

		expect(await recomputeDirtyKpis(env.DB, 50)).toEqual({ processed: 2, pending: 0 });
		expect(await daily("program_compliance")).toEqual([
			{ date: "2026-11-02", unit: "u1", num: 1, den: 2 },
			{ date: "2026-11-03", unit: "u1", num: 1, den: 1 },
		]);
		expect(await daily("timeliness")).toEqual([
			{ date: "2026-11-02", unit: "u1", num: 1, den: 1 },
			{ date: "2026-11-03", unit: "u1", num: 0, den: 1 },
		]);

		// Cerrar w2 solo marca el 2 de noviembre.
		await run(
			"UPDATE work_orders SET status = 'closed', closed_at = '2026-11-02T21:00:00Z' WHERE id = 'w2'",
		);
		expect(await recomputeDirtyKpis(env.DB, 50)).toEqual({ processed: 1, pending: 0 });
		expect((await daily("program_compliance"))[0]).toEqual({
			date: "2026-11-02",
			unit: "u1",
			num: 2,
			den: 2,
		});
	});

	it("cuenta lecturas, reprocesos y marca el servicio anterior y el nuevo al mover la OD", async () => {
		const reading = `INSERT INTO atp_readings (id, work_order_id, attempt, checkpoint_id, rlu, band, threshold_set_id, luminometer_id, swab_lot_id, measured_by, measured_at, captured_at, received_at)
			VALUES (?, 'w1', ?, 'cp', ?, ?, 'th', 'l', 'sl', ?, '2026-11-02T15:00:00Z', '2026-11-02T15:00:00Z', '2026-11-02T15:00:00Z')`;
		await run(reading, "r1", 1, 900, "fail", userId);
		await run(reading, "r2", 2, 40, "pass", userId);
		await recomputeDirtyKpis(env.DB, 50);
		const [first] = await daily("atp_first_pass");
		expect(first).toEqual({ date: "2026-11-02", unit: "u1", num: 0, den: 1 });
		expect((await daily("rework_rate"))[0]).toMatchObject({ num: 1, den: 1 });
		expect((await daily("checkpoint_pass"))[0]).toMatchObject({ num: 1, den: 2 });
		expect((await daily("attempts_to_pass"))[0]).toMatchObject({ num: 2, den: 1 });

		await run("UPDATE work_orders SET asset_id = 'a2' WHERE id = 'w3'");
		const dirty = await env.DB.prepare("SELECT unit_id FROM kpi_dirty ORDER BY unit_id").all();
		expect(dirty.results).toEqual([{ unit_id: "u1" }, { unit_id: "u2" }]);
		await recomputeDirtyKpis(env.DB, 50);
		expect((await daily("program_compliance")).map((r) => r.unit)).toEqual(["u1", "u2"]);
	});

	it("respeta el límite por ciclo y deja el resto pendiente", async () => {
		for (let i = 0; i < 3; i++)
			await run(
				order,
				`x${i}`,
				`X-${i}`,
				`2026-10-0${i + 1}`,
				"2026-10-01T12:00:00Z",
				"2026-10-01T22:00:00Z",
				"scheduled",
				null,
			);
		expect(await recomputeDirtyKpis(env.DB, 2)).toEqual({ processed: 2, pending: 1 });
		expect(await recomputeDirtyKpis(env.DB, 2)).toEqual({ processed: 1, pending: 0 });
	});

	it("la reconstrucción completa coincide con la incremental y omite lotes deshechos o en preparación", async () => {
		await run(
			order,
			"z1",
			"Z-1",
			"2026-11-02",
			"2026-11-02T12:00:00Z",
			"2026-11-02T22:00:00Z",
			"cancelled",
			null,
		);
		await run("UPDATE work_orders SET cancel_reason = 'batch_undone' WHERE id = 'z1'");
		await run(
			order,
			"z2",
			"Z-2",
			"2026-11-02",
			"2026-11-02T12:00:00Z",
			"2026-11-02T22:00:00Z",
			"scheduled",
			null,
		);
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
		const gross = (await daily("program_compliance_gross")).find(
			(r) => r.date === "2026-11-02" && r.unit === "u1",
		);
		expect(gross).toMatchObject({ num: 2, den: 2 });
	});
});
