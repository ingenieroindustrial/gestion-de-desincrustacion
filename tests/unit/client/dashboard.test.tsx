import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { router } from "../../../src/client/app/router.tsx";
import { queryClient } from "../../../src/client/auth/session.ts";

const coordinator = {
	id: "u2",
	username: "laura.gomez",
	fullName: "Laura Gómez",
	mustChangePassword: false,
	roles: [{ role: "coordinator", siteId: null, unitId: null }],
};

const weeks = ["2026-11-30", "2026-12-07", "2026-12-14"];
const indicator = (key: string, label: string, value: number | null, higherIsBetter = true) => ({
	key,
	label,
	unit: "ratio",
	formula: "Fórmula",
	meetsTarget: value === null ? null : value >= 0.85,
	higherIsBetter,
	value,
	previous: 0.8,
	numerator: 90,
	denominator: 100,
	trend: [0.8, 0.85, value],
	target: 0.85,
	targetIsExample: true,
});

const dashboard = {
	period: {
		weekCount: 3,
		from: weeks[0],
		to: "2026-12-16",
		previousFrom: "2026-11-09",
		previousTo: "2026-11-29",
		weeks,
	},
	freshness: { pendingBuckets: 0, generatedAt: "2026-12-16T12:00:00Z" },
	filters: {
		siteId: null,
		unitId: null,
		assetTypeId: null,
		heat: "atp_first_pass",
		assetTypes: [{ id: "at", name: "Bomba de infusión", class: "equipment" }],
		heatOptions: [{ key: "atp_first_pass", label: "Luminometría conforme a la primera" }],
		sites: [
			{ id: "sk", name: "Sede Kennedy" },
			{ id: "ss", name: "Sede Santa Ana" },
		],
		units: [
			{ id: "uk", name: "UCI Adultos", siteId: "sk", floor: "Piso 3" },
			{ id: "us", name: "Pediatría", siteId: "ss", floor: "Piso 1" },
		],
	},
	indicators: [
		indicator("atp_first_pass", "Luminometría conforme a la primera", 0.9),
		indicator("timeliness", "Realizadas a tiempo", null),
	],
	pChart: {
		centerLine: 0.85,
		points: [
			{ label: weeks[0], p: 0.8, n: 100, ucl: 0.95, lcl: 0.75, outOfControl: false },
			{ label: weeks[1], p: 0.7, n: 100, ucl: 0.95, lcl: 0.75, outOfControl: true },
			{ label: weeks[2], p: null, n: 0, ucl: null, lcl: null, outOfControl: false },
		],
	},
	heatmap: [
		{
			unitId: "uk",
			unit: "UCI Adultos",
			site: "Sede Kennedy",
			cells: [
				{ p: 0.92, n: 25 },
				{ p: 0.6, n: 20 },
				{ p: null, n: 0 },
			],
		},
	],
	hotspots: [
		{
			surface: "Teclado de la bomba",
			fails: 5,
			n: 40,
			failRate: 0.125,
		},
	],
	hotspotMinReadings: 20,
	live: {
		overdue: {
			total: 6,
			buckets: [
				{ key: "d1to3", label: "1 a 3 días", n: 3 },
				{ key: "d4to7", label: "4 a 7 días", n: 2 },
				{ key: "gt7d", label: "Más de 7 días", n: 1 },
			],
		},
		unsigned: { n: 4, oldestHours: 30, overThreshold: 2 },
		coverage: { total: 100, covered: 90, value: 0.9, target: 0.95, targetIsExample: true },
	},
	cycle: {
		siteId: "sk",
		today: "2026-12-16",
		goal: 11,
		days: 45,
		cycles: [],
		cycle: { id: "c1", startsOn: "2026-12-14", endsOn: "2026-12-18", total: 40, done: 12 },
		doneToday: 4,
		cycleDoneToday: 4,
		doneByDay: [
			{ date: "2026-12-14", n: 11 },
			{ date: "2026-12-16", n: 4 },
		],
		holidays: [],
	},
};

const floorPlan = {
	site: { id: "sk", name: "Sede Kennedy" },
	sites: [{ id: "sk", name: "Sede Kennedy" }],
	generatedAt: "2026-12-16T12:00:00Z",
	floors: [
		{
			level: 1,
			name: "Piso 1 · Urgencias",
			units: [
				{
					id: "u1",
					name: "Urgencias",
					rooms: [
						{
							assetId: "r1",
							code: "HAB-101-URG",
							name: "Cubículo 101",
							isolation: false,
							orderId: "o1",
							orderCode: "DES-1",
							status: "closed",
							scheduledDate: "2026-12-15",
							overdue: false,
							atp: "fail",
						},
						{
							assetId: "r2",
							code: "HAB-102-URG",
							name: "Cubículo 102",
							isolation: true,
							orderId: "o2",
							orderCode: "DES-2",
							status: "scheduled",
							scheduledDate: "2026-12-16",
							overdue: true,
							atp: null,
						},
					],
				},
			],
		},
	],
};

const drill = {
	metric: "atp_first_pass",
	label: "Luminometría conforme a la primera",
	formula: "Rondas conformes ÷ rondas medidas.",
	from: "2026-11-30",
	to: "2026-12-16",
	total: 2,
	items: [
		{
			id: "o1",
			code: "DES-1",
			status: "closed",
			scheduledDate: "2026-12-15",
			doneAt: "2026-12-15T15:00:00Z",
			assetCode: "HAB-101-URG",
			assetName: "Cubículo 101",
			unitName: "Urgencias",
			meets: false,
			detail: "0 de 1",
		},
		{
			id: "o2",
			code: "DES-2",
			status: "closed",
			scheduledDate: "2026-12-14",
			doneAt: "2026-12-15T15:00:00Z",
			assetCode: "HAB-102-URG",
			assetName: "Cubículo 102",
			unitName: "Urgencias",
			meets: true,
			detail: "1 de 1",
		},
	],
};

function bodyFor(url: string) {
	if (url.endsWith("/auth/me")) return coordinator;
	if (url.includes("/dashboard/floor-plan")) return floorPlan;
	if (url.includes("/dashboard/drill")) return drill;
	if (url.includes("/notifications")) return { items: [], unread: 3, nextBefore: null };
	return dashboard;
}

function renderAt(path: string) {
	return render(
		<RouterProvider
			router={createRouter({
				routeTree: router.routeTree,
				history: createMemoryHistory({ initialEntries: [path] }),
			})}
		/>,
	);
}

const calls: string[] = [];
beforeEach(() => {
	queryClient.clear();
	calls.length = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) => {
			calls.push(url);
			const body = bodyFor(url);
			return new Response(JSON.stringify(body), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}),
	);
});
afterEach(() => {
	vi.unstubAllGlobals();
	delete document.documentElement.dataset.theme;
});

describe("tablero", () => {
	it("muestra el avance del ciclo, lo pendiente, indicadores, control p, superficies críticas y plano", async () => {
		renderAt("/dashboard");
		const firstPass = await screen.findByRole("region", {
			name: "Luminometría conforme a la primera",
		});
		expect(within(firstPass).getByText(/^90,0/)).toBeInTheDocument();
		expect(within(firstPass).getByRole("link", { name: /Ver órdenes/ })).toHaveAttribute(
			"href",
			expect.stringContaining("indicador=atp_first_pass"),
		);
		expect(screen.getByRole("region", { name: "Realizadas a tiempo" })).toHaveTextContent(
			"Sin datos",
		);
		expect(screen.getByRole("region", { name: "Cobertura del ciclo" })).toHaveTextContent(
			"90 de 100",
		);
		expect(screen.getByRole("img", { name: /1 semana\(s\) fuera de control/ })).toBeInTheDocument();
		expect(screen.getByText("Teclado de la bomba")).toBeInTheDocument();
		expect(
			screen.getByRole("img", { name: "12 de 40 áreas realizadas en el ciclo" }),
		).toBeInTheDocument();
		// 28 pendientes más las 4 de hoy en 3 días hábiles: 11 al día, justo la meta.
		expect(screen.getByText(/Faltan 28 áreas y quedan 3 días hábiles/)).toHaveTextContent(
			"con 11 al día se termina a tiempo",
		);
		expect(screen.getByText("Faltan 7 para la meta del día")).toBeInTheDocument();
		const days = within(screen.getByRole("list", { name: "Realizadas por día" }));
		expect(days.getAllByRole("listitem")).toHaveLength(5);
		expect(days.getByText("14/12/2026: 11 realizadas, cumple la meta")).toBeInTheDocument();
		expect(days.getByText("17/12/2026: por venir")).toBeInTheDocument();
		expect(screen.getByRole("region", { name: "Órdenes vencidas" })).toHaveTextContent("6");
		expect(screen.getByRole("link", { name: "Más de 7 días" })).toHaveAttribute(
			"href",
			expect.stringContaining("tramo=gt7d"),
		);
		expect(screen.getByRole("region", { name: "Rondas sin firmar" })).toHaveTextContent("4");
		expect(
			await screen.findByRole("link", { name: /Cubículo 101: No cumple/ }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: /Cubículo 102: Vencida · DES-2 · aislamiento/ }),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Notificaciones, 3 sin leer/ })).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("Sede"), { target: { value: "ss" } });
		const unit = screen.getByLabelText("Servicio");
		await screen.findByRole("region", { name: "Realizadas a tiempo" });
		expect(within(unit).queryByText(/UCI Adultos/)).toBeNull();
		expect(calls.some((u) => u.includes("siteId=ss"))).toBe(true);
	});

	it("profundiza: lista las órdenes con su resultado y enlaza al detalle", async () => {
		renderAt("/dashboard/detalle?indicador=atp_first_pass");
		expect(
			await screen.findByRole("heading", { name: "Luminometría conforme a la primera" }),
		).toBeInTheDocument();
		const rows = screen.getAllByRole("row");
		expect(rows[1]).toHaveTextContent("No cumple");
		expect(rows[2]).toHaveTextContent("Cumple");
		expect(screen.getByRole("link", { name: "DES-1" })).toHaveAttribute("href", "/ordenes/o1");
		expect(
			calls.some((u) => u.includes("/dashboard/drill?") && u.includes("metric=atp_first_pass")),
		).toBe(true);
	});

	it("ya no tiene sala de situación y los enlaces anteriores llegan al Dashboard (ADR 0041)", async () => {
		renderAt("/tablero");
		expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
		expect(screen.queryByRole("link", { name: /sala de situación/ })).toBeNull();
	});
});
