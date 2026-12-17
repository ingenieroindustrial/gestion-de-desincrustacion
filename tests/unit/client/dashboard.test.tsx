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
		crewId: null,
		heat: "atp_first_pass",
		assetTypes: [{ id: "at", name: "Bomba de infusión", class: "equipment" }],
		crews: [{ id: "c1", name: "Cuadrilla Kennedy", siteId: "sk" }],
		heatOptions: [{ key: "atp_first_pass", label: "Conformidad ATP al primer intento" }],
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
		indicator("atp_first_pass", "Conformidad ATP al primer intento", 0.9),
		indicator("timeliness", "Oportunidad", null),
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
			checkpointId: "c1",
			checkpoint: "Teclado de la bomba",
			assetType: "Bomba de infusión",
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
				{ key: "lt24h", label: "0–24 h", n: 3 },
				{ key: "d1to3", label: "1–3 días", n: 2 },
				{ key: "gt3d", label: "Más de 3 días", n: 1 },
			],
		},
		signaturePending: { n: 4, oldestHours: 30, overThreshold: 2 },
		unfitOpen: { n: 1, oldestHours: 50, overThreshold: 1 },
		escalated: { n: 0, oldestHours: null, overThreshold: 0 },
		cycleHours: { n: 80, median: 1.8, p90: 3.2 },
		coverage: { total: 100, covered: 90, value: 0.9, target: 0.95, targetIsExample: true },
		acceptedNonconformities: 2,
	},
	rluByModel: [{ model: "Neogen Clean-Trace", n: 500, median: 48, p90: 140 }],
	issuesPareto: [
		{ code: "room_occupied", label: "Habitación ocupada", n: 8, share: 0.8, cumulative: 0.8 },
		{ code: "missing_supplies", label: "Falta de insumos", n: 2, share: 0.2, cumulative: 1 },
	],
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
							status: "assigned",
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
	label: "Conformidad ATP al primer intento",
	formula: "OD con todos los puntos conformes en el intento 1 ÷ OD con luminometría.",
	from: "2026-11-30",
	to: "2026-12-16",
	total: 2,
	items: [
		{
			id: "o1",
			code: "DES-1",
			status: "closed",
			scheduledDate: "2026-12-15",
			closedAt: null,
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
			closedAt: null,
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
	if (url.includes("/dashboard/rlu-distribution")) return { items: [] };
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
	it("muestra indicadores, situación actual, control p, Pareto, puntos calientes, mapa de calor y plano", async () => {
		renderAt("/tablero");
		const firstPass = await screen.findByRole("region", {
			name: "Conformidad ATP al primer intento",
		});
		expect(within(firstPass).getByText(/^90,0/)).toBeInTheDocument();
		expect(within(firstPass).getByRole("link", { name: /Ver órdenes/ })).toHaveAttribute(
			"href",
			expect.stringContaining("indicador=atp_first_pass"),
		);
		expect(screen.getByRole("region", { name: "Oportunidad" })).toHaveTextContent("Sin datos");
		expect(screen.getByRole("region", { name: "Cobertura" })).toHaveTextContent("90 de 100");
		expect(screen.getByRole("img", { name: /1 semana\(s\) fuera de control/ })).toBeInTheDocument();
		expect(screen.getByText("Teclado de la bomba")).toBeInTheDocument();
		expect(screen.getByRole("region", { name: "Vencidas abiertas" })).toHaveTextContent("6");
		expect(screen.getByRole("link", { name: "Más de 3 días" })).toHaveAttribute(
			"href",
			expect.stringContaining("tramo=gt3d"),
		);
		expect(screen.getByRole("region", { name: "Firmas de entrega pendientes" })).toHaveTextContent(
			"4",
		);
		expect(screen.getByRole("region", { name: "Pareto de novedades" })).toHaveTextContent(
			"Habitación ocupada",
		);
		expect(screen.getByText("Neogen Clean-Trace")).toBeInTheDocument();
		expect(
			await screen.findByRole("link", { name: /Cubículo 101: ATP no conforme/ }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: /Cubículo 102: Vencida · DES-2 · aislamiento/ }),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Notificaciones, 3 sin leer/ })).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("Sede"), { target: { value: "ss" } });
		const unit = screen.getByLabelText("Servicio");
		await screen.findByRole("region", { name: "Oportunidad" });
		expect(within(unit).queryByText(/UCI Adultos/)).toBeNull();
		expect(calls.some((u) => u.includes("siteId=ss"))).toBe(true);
	});

	it("profundiza: lista las órdenes con su resultado y enlaza al detalle", async () => {
		renderAt("/tablero/detalle?indicador=atp_first_pass");
		expect(
			await screen.findByRole("heading", { name: "Conformidad ATP al primer intento" }),
		).toBeInTheDocument();
		const rows = screen.getAllByRole("row");
		expect(rows[1]).toHaveTextContent("No cumple");
		expect(rows[2]).toHaveTextContent("Cumple");
		expect(screen.getByRole("link", { name: "DES-1" })).toHaveAttribute("href", "/ordenes/o1");
		expect(
			calls.some((u) => u.includes("/dashboard/drill?") && u.includes("metric=atp_first_pass")),
		).toBe(true);
	});

	it("abre la sala de situación en tema nocturno con rotación que se puede pausar", async () => {
		const { unmount } = renderAt("/tablero/sala");
		expect(await screen.findByRole("heading", { name: "Indicadores" })).toBeInTheDocument();
		expect(document.documentElement.dataset.theme).toBe("night");
		fireEvent.click(screen.getByRole("button", { name: "Pausar rotación" }));
		expect(screen.getByRole("button", { name: "Reanudar rotación" })).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Plano en vivo" }));
		expect(
			await screen.findByRole("img", { name: /Cubículo 101: ATP no conforme/ }),
		).toBeInTheDocument();
		unmount();
		expect(document.documentElement.dataset.theme).toBeUndefined();
	});
});
