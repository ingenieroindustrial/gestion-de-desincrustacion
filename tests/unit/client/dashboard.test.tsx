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
	filters: {
		siteId: null,
		unitId: null,
		sites: [
			{ id: "sk", name: "Sede Kennedy" },
			{ id: "ss", name: "Sede Santa Ana" },
		],
		units: [
			{ id: "uk", name: "UCI Adultos", siteId: "sk" },
			{ id: "us", name: "Pediatría", siteId: "ss" },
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
	overdue: { total: 6, buckets: { "0-24h": 3, "1-3d": 2, ">3d": 1 } },
};

const calls: string[] = [];
beforeEach(() => {
	queryClient.clear();
	calls.length = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) => {
			calls.push(url);
			const body = url.endsWith("/auth/me") ? coordinator : dashboard;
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
	it("muestra indicadores, control p, puntos calientes y mapa de calor", async () => {
		render(
			<RouterProvider
				router={createRouter({
					routeTree: router.routeTree,
					history: createMemoryHistory({ initialEntries: ["/tablero"] }),
				})}
			/>,
		);
		const firstPass = await screen.findByRole("region", {
			name: "Conformidad ATP al primer intento",
		});
		expect(within(firstPass).getByText(/^90,0/)).toBeInTheDocument();
		expect(screen.getByRole("region", { name: "Oportunidad" })).toHaveTextContent("Sin datos");
		expect(screen.getByRole("img", { name: /1 semana\(s\) fuera de control/ })).toBeInTheDocument();
		expect(screen.getByText("Teclado de la bomba")).toBeInTheDocument();
		expect(screen.getByRole("table")).toHaveTextContent("UCI Adultos");
		expect(screen.getByRole("region", { name: "Vencidas abiertas" })).toHaveTextContent("6");

		fireEvent.change(screen.getByLabelText("Sede"), { target: { value: "ss" } });
		const unit = screen.getByLabelText("Servicio");
		expect(within(unit).queryByText("UCI Adultos")).toBeNull();
		await screen.findByRole("region", { name: "Oportunidad" });
		expect(calls.some((u) => u.includes("siteId=ss"))).toBe(true);

		const toggle = screen.getByRole("button", { name: /sala de situación/ });
		fireEvent.click(toggle);
		expect(toggle).toHaveAttribute("aria-pressed", "true");
		expect(document.documentElement.dataset.theme).toBe("night");
	});
});
