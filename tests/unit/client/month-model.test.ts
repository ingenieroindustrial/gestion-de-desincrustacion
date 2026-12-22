import { describe, expect, it } from "vite-plus/test";
import type { MonthAsset, MonthOrder } from "../../../src/client/routes/schedule/api.ts";
import {
	buildEntries,
	groupByDate,
	hours,
} from "../../../src/client/routes/schedule/month-model.ts";

const asset = (id: string): MonthAsset => ({
	id,
	code: id,
	name: id,
	class: "room",
	unitId: "u",
	unitName: "Urgencias",
	floorId: "f",
	floorName: "Piso 1",
	floorLevel: 1,
	minutes: 30,
	lastVisit: null,
	overdueSince: null,
});
const order = (assetId: string, status: MonthOrder["status"], date: string): MonthOrder => ({
	id: `${assetId}-${date}`,
	code: "DES-1",
	status,
	date,
	assetId,
});

describe("mes de programación", () => {
	const context = {
		today: "2027-01-15",
		assets: ["a", "b", "c", "d", "e"].map(asset),
		orders: [
			order("a", "scheduled", "2027-01-20"),
			order("b", "scheduled", "2027-01-14"),
			order("c", "closed", "2027-01-10"),
		],
	};

	it("distingue lo programado, vencido, realizado, propuesto y sin programar", () => {
		const entries = buildEntries(context, [
			{ assetId: "d", date: "2027-01-21" },
			{ assetId: "a", date: "2027-01-22" },
		]);
		expect(entries.map((e) => [e.asset.id, e.state, e.date])).toEqual([
			["a", "scheduled", "2027-01-20"],
			["b", "overdue", "2027-01-14"],
			["c", "done", "2027-01-10"],
			["d", "proposed", "2027-01-21"],
			["e", "none", null],
		]);
	});

	it("con varias órdenes en el mes manda la pendiente", () => {
		const orders = [order("a", "done", "2027-01-05"), order("a", "scheduled", "2027-01-20")];
		expect(buildEntries({ ...context, orders }, null)[0]?.date).toBe("2027-01-20");
	});

	it("agrupa por fecha, primero lo que no tiene", () => {
		const days = groupByDate(buildEntries(context, null));
		expect(days.map(([d, list]) => [d, list.length])).toEqual([
			["", 2],
			["2027-01-10", 1],
			["2027-01-14", 1],
			["2027-01-20", 1],
		]);
	});

	it("escribe la carga en horas y minutos", () => {
		expect([0, 45, 60, 150].map(hours)).toEqual(["0 min", "45 min", "1 h", "2 h 30 min"]);
	});
});
