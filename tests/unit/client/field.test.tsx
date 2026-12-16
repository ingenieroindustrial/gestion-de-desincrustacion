import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { router } from "../../../src/client/app/router.tsx";
import { queryClient } from "../../../src/client/auth/session.ts";

const operator = {
	id: "u1",
	username: "carlos.rojas",
	fullName: "Carlos Rojas",
	mustChangePassword: false,
	roles: [{ role: "operator", siteId: null, unitId: null }],
};

const limits = { id: "t1", passMax: 250, cautionMax: null, version: 1, isExample: true };

const detail = {
	order: {
		id: "o1",
		code: "DES-2026-000001",
		status: "pending_atp",
		attempt: 1,
		reworkCount: 0,
		maxReworkAttempts: 2,
		windowStart: "2026-12-16T12:00:00.000Z",
		windowEnd: "2026-12-17T00:00:00.000Z",
		requiresBiomedCheck: true,
	},
	asset: {
		id: "a1",
		code: "VM-1",
		name: "Ventilador VM-80",
		class: "equipment",
		typeName: "Ventilador",
		unit: "UCI Adultos",
		floor: "Piso 2",
		site: "Sede Kennedy",
	},
	luminometerModel: "Neogen Clean-Trace",
	checkpoints: [
		{ id: "c1", name: "Panel", category: "high_touch", thresholds: limits, history: [40, 60, 55] },
		{ id: "c2", name: "Manijas", category: "high_touch", thresholds: limits, history: [] },
	],
	luminometers: [
		{
			id: "l1",
			serial: "CT-1",
			model: "Neogen Clean-Trace",
			verificationDueAt: null,
			verificationOverdue: false,
		},
	],
	swabLots: [{ id: "s1", lot: "UXL-1", expiresAt: "2027-04-15T00:00:00.000Z" }],
};

function respond(body: unknown) {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { "content-type": "application/json" },
	});
}

let posted: unknown = null;

beforeEach(() => {
	queryClient.clear();
	posted = null;
	vi.useFakeTimers({ shouldAdvanceTime: true });
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			if (url.endsWith("/auth/me")) return respond(operator);
			if (url.endsWith("/field/shift")) return respond({ date: "2026-12-16", orders: [] });
			if (url.endsWith("/field/orders/o1/atp")) {
				posted = JSON.parse(init?.body as string);
				return respond({
					status: "rework",
					escalated: false,
					attempt: 1,
					allConforming: false,
					failingCheckpointIds: ["c2"],
					cautionCheckpointIds: [],
					readings: [],
				});
			}
			return respond(detail);
		}),
	);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function type(value: string) {
	for (const digit of value)
		fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${digit}$`) }));
}

describe("captura de luminometría en campo", () => {
	it("muestra el estado vacío de Mi turno", async () => {
		render(
			<RouterProvider
				router={createRouter({
					routeTree: router.routeTree,
					history: createMemoryHistory({ initialEntries: ["/campo"] }),
				})}
			/>,
		);
		expect(await screen.findByText("No tiene órdenes para hoy")).toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent(/En línea/);
	});

	it("registra un punto a la vez, permite deshacer y envía el lote", async () => {
		render(
			<RouterProvider
				router={createRouter({
					routeTree: router.routeTree,
					history: createMemoryHistory({ initialEntries: ["/campo/orden/o1"] }),
				})}
			/>,
		);
		expect(await screen.findByText("Bandas de ejemplo")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Comenzar lecturas" }));

		expect(screen.getByText("Punto 1 de 2")).toBeInTheDocument();
		type("45");
		fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
		expect(screen.getByText("Conforme")).toBeInTheDocument();
		await act(() => vi.advanceTimersByTimeAsync(1200));
		expect(screen.getByText("Punto 2 de 2")).toBeInTheDocument();

		// Deshacer devuelve el valor anterior al teclado.
		fireEvent.click(screen.getByRole("button", { name: /Deshacer/ }));
		expect(screen.getByText("Punto 1 de 2")).toBeInTheDocument();
		expect(screen.getByText("45", { selector: "output" })).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
		await act(() => vi.advanceTimersByTimeAsync(1200));

		type("2400");
		fireEvent.click(screen.getByRole("button", { name: "Registrar último" }));
		await act(() => vi.advanceTimersByTimeAsync(1200));

		expect(await screen.findByText("Revise antes de enviar")).toBeInTheDocument();
		expect(screen.getByText(/1 conformes · 0 en precaución · 1 no conformes/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Enviar lecturas" }));

		expect(await screen.findByText("1 punto no conforme")).toBeInTheDocument();
		expect(posted).toMatchObject({
			luminometerId: "l1",
			swabLotId: "s1",
			readings: [
				{ checkpointId: "c1", rlu: 45 },
				{ checkpointId: "c2", rlu: 2400 },
			],
		});
	});
});
