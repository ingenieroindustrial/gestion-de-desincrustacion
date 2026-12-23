import { describe, expect, it } from "vite-plus/test";
import type { Area, CycleOrder, CycleProgress } from "../../../src/client/routes/schedule/api.ts";
import { areaEntries } from "../../../src/client/routes/schedule/cycle-model.ts";
import { areaCount, paceOf, paceText } from "../../../src/client/routes/schedule/cycle-text.ts";

const area = (id: string, lastVisit: string | null = null) =>
	({ id, code: id, name: id, included: true, lastVisit }) as Area;
const order = (assetId: string, status: CycleOrder["status"], doneAt: string | null = null) =>
	({ id: `${assetId}-${status}`, assetId, areaCode: assetId, status, doneAt }) as CycleOrder;

describe("áreas del ciclo", () => {
	it("separa lo pendiente, lo realizado y lo que está fuera, de lo más antiguo a lo más reciente", () => {
		const entries = areaEntries({
			areas: [area("A", "2026-11-20"), area("B", "2026-10-01"), area("C"), area("D")],
			orders: [
				order("A", "scheduled"),
				order("B", "scheduled"),
				order("C", "closed", "2026-12-20T15:00:00Z"),
			],
		});
		expect(entries.map((e) => [e.area.id, e.state])).toEqual([
			["C", "done"],
			["D", "out"],
			["B", "pending"],
			["A", "pending"],
		]);
	});

	it("la orden vigente manda sobre la que pasó de ciclo y el área retirada conserva la suya", () => {
		const entries = areaEntries({
			areas: [area("A")],
			orders: [order("A", "cancelled"), order("A", "scheduled"), order("Z", "done", "2026-12-20")],
		});
		expect(entries.map((e) => [e.area.id, e.order?.status])).toEqual([
			["A", "scheduled"],
			["Z", "done"],
		]);
	});
});

describe("ritmo del ciclo en palabras", () => {
	const text = (over: Partial<CycleProgress>, total: number, done: number) => {
		const progress = {
			today: "2027-01-04",
			goal: 11,
			holidays: [],
			cycleDoneToday: 0,
			cycle: { id: "c", startsOn: "2027-01-04", endsOn: "2027-01-08", total, done },
			...over,
		} as unknown as CycleProgress;
		const pace = paceOf(progress);
		return pace && paceText(pace, progress);
	};

	it("dice si con la meta alcanza", () => {
		expect(text({}, 50, 0)).toEqual({
			text: "Faltan 50 áreas y quedan 5 días hábiles: con 10 al día se termina a tiempo.",
			late: false,
		});
		expect(text({}, 100, 0)?.text).toContain("hacen falta 20 al día, más que la meta de 11");
		expect(text({}, 100, 0)?.late).toBe(true);
	});

	it("distingue terminado, cerrado y sin empezar", () => {
		expect(text({}, 5, 5)?.text).toBe("Todas las áreas quedaron realizadas.");
		expect(text({ today: "2027-01-12" }, 5, 4)).toEqual({
			text: "El ciclo cerró y falta 1 área por realizar.",
			late: true,
		});
		expect(text({ today: "2027-01-02" }, 5, 0)?.text).toBe("Empieza el 04/01/2027.");
		expect(text({ cycle: null }, 0, 0)).toBeNull();
	});

	it("cuenta en singular y plural", () => {
		expect([areaCount(1), areaCount(1200)]).toEqual(["1 área", "1.200 áreas"]);
	});
});
