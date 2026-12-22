import { describe, expect, it } from "vite-plus/test";
import type { MonthAsset, MonthOrder } from "../../../src/client/routes/schedule/api.ts";
import { DEFAULT_RULE, hours } from "../../../src/shared/index.ts";
import {
	buildEntries,
	classCount,
	groupByDate,
	loadByDay,
	movableEntries,
	pendingToSchedule,
	ruleSummary,
	SKIPPED,
	skipReason,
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
	plannedBefore: null,
	typeMinutes: 30,
	...DEFAULT_RULE,
});
const order = (assetId: string, status: MonthOrder["status"], date: string): MonthOrder => ({
	id: `${assetId}-${date}`,
	code: "DES-1",
	status,
	date,
	assetId,
	minutes: 30,
});

describe("mes de programación", () => {
	const context = {
		today: "2027-01-15",
		month: "2027-01",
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

	it("separa lo que no entra este mes y dice por qué", () => {
		const manual = { ...asset("m"), included: false };
		const quarterly = { ...asset("t"), everyMonths: 3, lastVisit: "2026-12-04" };
		const planned = { ...asset("p"), everyMonths: 2, plannedBefore: "2026-12-30" };
		const entries = buildEntries(
			{ ...context, assets: [manual, quarterly, planned, asset("n")], orders: [] },
			[{ assetId: "m", date: "2027-01-21" }],
		);
		// Lo que se pone a mano en la propuesta entra aunque no sea automático.
		expect(entries.map((e) => e.state)).toEqual(["proposed", "skipped", "skipped", "none"]);
		expect(groupByDate(entries).map(([d]) => d)).toEqual(["", "2027-01-21", SKIPPED]);
		expect(skipReason(manual)).toBe("Solo a mano");
		expect(skipReason(quarterly)).toMatch(/^Toca en marzo/);
	});

	it("avisa lo que falta por clase solo cuando el mes ya tiene algo programado", () => {
		const equipment = { ...asset("q"), class: "equipment" as const };
		const assets = [asset("a"), asset("b"), equipment];
		const build = (proposal: { assetId: string; date: string }[]) =>
			buildEntries({ ...context, assets, orders: [] }, proposal);
		expect(pendingToSchedule(build([]))).toEqual([]);
		const pending = pendingToSchedule(build([{ assetId: "q", date: "2027-01-21" }]));
		expect(classCount(pending)).toBe("2 habitaciones");
		expect(classCount(build([]))).toBe("2 habitaciones y 1 equipo");
	});

	it("suma por día todas las órdenes y lo propuesto", () => {
		const entries = buildEntries(context, [{ assetId: "d", date: "2027-01-20" }]);
		expect(loadByDay(context.orders, entries)).toEqual({
			"2027-01-20": 60,
			"2027-01-14": 30,
			"2027-01-10": 30,
		});
	});

	it("resume los parámetros en una frase", () => {
		expect(ruleSummary(DEFAULT_RULE)).toBe("cada mes, cualquier día hábil");
		expect(
			ruleSummary({
				...DEFAULT_RULE,
				everyMonths: 2,
				preferredWeek: 1,
				preferredWeekday: 2,
				groupName: "UCI",
			}),
		).toBe("cada 2 meses, primera semana, martes, en el grupo UCI");
		expect(ruleSummary({ ...DEFAULT_RULE, included: false })).toMatch(/a mano/);
	});
});

describe("lo propuesto que se puede mover para nivelar", () => {
	it("respeta lo ubicado a mano, lo que tiene parámetros y las órdenes", () => {
		const proposal = [
			{ assetId: "auto", date: "2027-01-20" },
			{ assetId: "mano", date: "2027-01-20", byHand: true },
			{ assetId: "martes", date: "2027-01-19" },
			{ assetId: "grupo", date: "2027-01-19" },
		];
		const entries = buildEntries(
			{
				today: "2027-01-15",
				month: "2027-01",
				assets: [
					asset("auto"),
					asset("mano"),
					{ ...asset("martes"), preferredWeekday: 2 },
					{ ...asset("grupo"), groupName: "UCI" },
					asset("orden"),
				],
				orders: [order("orden", "scheduled", "2027-01-21")],
			},
			proposal,
		);
		expect(movableEntries(entries, proposal).map((m) => m.asset.id)).toEqual(["auto"]);
	});
});
