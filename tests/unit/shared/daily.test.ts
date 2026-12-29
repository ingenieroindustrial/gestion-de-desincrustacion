import { describe, expect, it } from "vite-plus/test";
import {
	dailyIncomplete,
	dailyReports,
	dailyRole,
	dailySummary,
	dailyPending,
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
	visitDate = "2027-01-15",
	roomId: string | null = null,
): DailyVisit => ({
	order: { code: `DES-${assetCode}`, assetId: assetCode, assetCode, roomId },
	visitDate,
	round: value,
});
const firma = (fullName: string, role: "delivered" | "received" = "delivered") => ({
	role,
	fullName,
	jobTitle: null,
	signatureSvg: `<svg>${fullName}</svg>`,
});

describe("informe del día por habitación (ADR 0031 y 0045)", () => {
	it("junta en una hoja la habitación con sus equipos del mismo día (ADR 0045)", () => {
		const equipment = (code: string, roomId: string | null, day = "2027-01-15") =>
			visit(code, round(), day, roomId);
		const reports = dailyReports([
			equipment("EQ-1", "HAB-2"),
			visit("HAB-2"),
			visit("HAB-3"),
			equipment("EQ-9", null),
			equipment("EQ-2", "HAB-2", "2027-01-16"),
		]);
		expect(reports.map((r) => [r.date, r.visits.map((v) => v.order.assetCode)])).toEqual([
			["2027-01-15", ["EQ-1", "HAB-2"]],
			["2027-01-15", ["HAB-3"]],
			["2027-01-15", ["EQ-9"]],
			["2027-01-16", ["EQ-2"]],
		]);
	});

	it("queda por firmar, por revisar o firmada según las firmas de todas sus visitas", () => {
		const all = [
			firma("Ana"),
			firma("Luis", "received"),
			{ ...firma("Eva"), role: "reviewed" as const },
		];
		const signed = visit("HAB-1", round({ signatures: all }));
		const two = visit("HAB-2", round({ signatures: all.slice(0, 2) }));
		expect(dailyPending([signed])).toBeNull();
		expect(dailyPending([signed, visit("HAB-3")])).toBe("sign");
		expect(dailyPending([signed, two])).toBe("review");
	});

	it("resume horas, ubicaciones, notas, batería y luminometría", () => {
		const reading = {
			surface: "Baranda",
			rlu: 900,
			retestRlu: null,
			thirdRlu: null,
			thirdMeets: null,
			notes: null,
		};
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
			locations: ["Habitación 101"],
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
		expect(dailySummary([visit("A", round({ specificLocation: "" }))]).locations).toEqual([]);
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
