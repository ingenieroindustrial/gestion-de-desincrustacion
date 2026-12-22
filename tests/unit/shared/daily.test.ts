import { describe, expect, it } from "vite-plus/test";
import {
	dailyIncomplete,
	dailyReports,
	dailyRole,
	dailySummary,
	type DailyVisit,
} from "../../../src/shared/round/daily.ts";

type Round = NonNullable<DailyVisit["round"]>;

const round = (patch: Partial<Round> = {}): Round => ({
	roundDate: "2027-01-15",
	startTime: "08:00",
	endTime: "09:00",
	specificLocation: "Habitación 101",
	equipment: [],
	otherNotes: null,
	readings: [],
	batteryConnected: true,
	batteryReason: null,
	signatures: [],
	...patch,
});
const visit = (
	assetCode: string,
	value: Round | null = round(),
	unitId = "u1",
	visitDate = "2027-01-15",
): DailyVisit => ({
	order: { code: `DES-${assetCode}`, assetCode, unitId },
	visitDate,
	round: value,
});
const firma = (fullName: string, role: "delivered" | "received" = "delivered") => ({
	role,
	fullName,
	jobTitle: null,
	signatureSvg: `<svg>${fullName}</svg>`,
});

describe("informe del día por servicio (ADR 0031)", () => {
	it("junta en una hoja las visitas del mismo servicio y día, ordenadas por código", () => {
		const reports = dailyReports([
			visit("HAB-10"),
			visit("HAB-2"),
			visit("EQ-1"),
			visit("HAB-3", round(), "u2"),
			visit("HAB-4", round(), "u1", "2027-01-16"),
		]);
		expect(reports.map((r) => [r.date, r.unitId, r.visits.map((v) => v.order.assetCode)])).toEqual([
			["2027-01-15", "u1", ["EQ-1", "HAB-2", "HAB-10"]],
			["2027-01-15", "u2", ["HAB-3"]],
			["2027-01-16", "u1", ["HAB-4"]],
		]);
	});

	it("resume horas, ubicaciones, notas, batería y luminometría", () => {
		const reading = { surface: "Baranda", rlu: 900, retestRlu: null, notes: null };
		const summary = dailySummary([
			visit("HAB-1", round({ otherNotes: "Falta persiana" })),
			visit(
				"HAB-2",
				round({
					startTime: "07:30",
					endTime: "11:00",
					batteryConnected: false,
					batteryReason: "Sin toma",
					readings: [{ ...reading, meets: false, retestMeets: null }],
				}),
			),
			visit("HAB-3", null),
		]);
		expect(summary).toEqual({
			startTime: "07:30",
			endTime: "11:00",
			locations: ["HAB-1", "HAB-2", "HAB-3"],
			otherNotes: "HAB-1: Falta persiana",
			batteryConnected: false,
			batteryReason: "HAB-2: Sin toma",
			readings: "fail",
		});
	});

	it("no afirma que la batería quedó conectada si falta una visita por registrar", () => {
		expect(dailySummary([visit("A"), visit("B", null)]).batteryConnected).toBeNull();
		expect(dailySummary([visit("A"), visit("B")]).batteryConnected).toBe(true);
		expect(dailySummary([visit("A", null)])).toMatchObject({ startTime: null, endTime: null });
		expect(dailySummary([visit("A")]).locations).toEqual(["Habitación 101"]);
		expect(dailySummary([visit("A", round({ otherNotes: "Ok" }))]).otherNotes).toBe("Ok");
	});

	it("una firma cuenta una vez y dice qué visitas faltan por firmar", () => {
		const ana = firma("Ana Ruiz");
		const visits = [
			visit("A", round({ signatures: [ana, firma("Luis Paz", "received")] })),
			visit("B", round({ signatures: [ana] })),
			visit("C"),
			visit("D", null),
			visit("E", round({ endTime: null })),
		];
		const delivered = dailyRole(visits, "delivered");
		expect(delivered.signatures).toEqual([ana]);
		expect(delivered.unsigned.map((v) => v.order.assetCode)).toEqual(["C", "D", "E"]);
		expect(dailyRole(visits, "reviewed").signatures).toEqual([]);
		expect(dailyIncomplete(visits).map((v) => v.order.assetCode)).toEqual(["D", "E"]);
	});
});
