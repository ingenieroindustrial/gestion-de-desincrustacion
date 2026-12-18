import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { router } from "../../../src/client/app/router.tsx";
import { queryClient } from "../../../src/client/auth/session.ts";
import { openFieldDb } from "../../../src/client/offline/db.ts";

// ADR 0022: el responsable de Biomédica hace todo el registro de campo.
const biomedical = {
	id: "u1",
	username: "andres.castro",
	fullName: "Andrés Castro",
	mustChangePassword: false,
	roles: [{ role: "biomedical", siteId: null, unitId: null }],
};

const limits = { id: "t1", passMax: 250, cautionMax: null, version: 1, isExample: true };

const settings = {
	physicalStates: ["Bueno", "Regular", "Malo"],
	functionalStates: ["Funciona", "No funciona"],
	blockingFunctionalStates: ["No funciona"],
	issueReasons: [
		{ code: "room_occupied", label: "Habitación ocupada" },
		{ code: "other", label: "Otro" },
	],
	photosRequired: false,
	photosMaxPerOrder: 4,
	maxBackdateHours: 12,
	cautionCountsAsPass: false,
};

function detailWith(status: string, overrides: Record<string, unknown> = {}) {
	return {
		order: {
			id: "o1",
			code: "DES-2026-000001",
			status,
			kind: "routine",
			scheduledDate: "2026-12-16",
			attempt: 1,
			reworkCount: 0,
			extraAttempts: 0,
			maxReworkAttempts: 2,
			windowStart: "2026-12-16T12:00:00.000Z",
			windowEnd: "2026-12-17T00:00:00.000Z",
		},
		asset: {
			id: "a1",
			code: "HAB-401",
			name: "Habitación 401",
			class: "room",
			qrToken: "tok-401",
			typeName: "Habitación",
			unit: "UCI Adultos",
			floor: "Piso 4",
			site: "Sede Kennedy",
		},
		equipment: [],
		checks: [],
		execution: null,
		issue: null,
		acceptance: null,
		photos: [],
		luminometerModel: "Neogen Clean-Trace",
		checkpoints: [
			{ id: "c1", name: "Baranda", category: "high_touch", thresholds: limits, history: [40, 60] },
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
		settings,
		...overrides,
	};
}

function respond(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
	});
}

interface Posted {
	path: string;
	body: unknown;
	key: string | null;
}

let detail: ReturnType<typeof detailWith>;
let posts: Posted[];

beforeEach(async () => {
	queryClient.clear();
	const db = await openFieldDb();
	await db.outbox.clear();
	await db.cache.clear();
	posts = [];
	detail = detailWith("pending_atp");
	vi.useFakeTimers({ shouldAdvanceTime: true });
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			if (url.endsWith("/auth/me")) return respond(biomedical);
			if (url.endsWith("/field/shift")) return respond({ date: "2026-12-16", orders: [] });
			if (init?.method === "POST") {
				const headers = new Headers(init.headers);
				posts.push({
					path: url.replace("/api/v1", ""),
					body: JSON.parse(init.body as string),
					key: headers.get("idempotency-key"),
				});
				return respond({ ok: true });
			}
			return respond(detail);
		}),
	);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function renderAt(path: string) {
	render(
		<RouterProvider
			router={createRouter({
				routeTree: router.routeTree,
				history: createMemoryHistory({ initialEntries: [path] }),
			})}
		/>,
	);
}

function type(value: string) {
	for (const digit of value)
		fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${digit}$`) }));
}

describe("registro de campo de Biomédica", () => {
	it("muestra el estado vacío de Mi turno", async () => {
		renderAt("/campo");
		expect(await screen.findByText("No hay órdenes pendientes hoy")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Escanear QR/ })).toBeInTheDocument();
	});

	it("exige confirmar el activo y envía la ejecución con clave de idempotencia", async () => {
		detail = detailWith("assigned");
		renderAt("/campo/orden/o1");
		const register = await screen.findByRole("button", { name: "Registrar ejecución" });
		fireEvent.click(register);
		expect(
			await screen.findByText("Escanee el QR o confirme el activo por su código."),
		).toBeInTheDocument();
		expect(posts).toHaveLength(0);

		fireEvent.click(screen.getByRole("checkbox", { name: /confirmo que estoy en/ }));
		fireEvent.click(register);
		await waitFor(() => expect(posts).toHaveLength(1));
		expect(posts[0]).toMatchObject({
			path: "/field/orders/o1/execution",
			body: { method: "code", qrToken: null, equipment: [] },
		});
		expect(posts[0]?.key).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
	});

	it("registra un punto a la vez, permite deshacer y deja el resultado a la vista", async () => {
		renderAt("/campo/orden/o1");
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
		await waitFor(() => expect(posts).toHaveLength(1));
		expect(posts[0]).toMatchObject({
			path: "/field/orders/o1/atp",
			body: {
				luminometerId: "l1",
				swabLotId: "s1",
				readings: [
					{ checkpointId: "c1", rlu: 45 },
					{ checkpointId: "c2", rlu: 2400 },
				],
			},
		});
		// La recarga tras sincronizar no borra el resultado.
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(screen.getByText("1 punto no conforme")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Volver a Mi turno" })).toBeInTheDocument();
	});

	it("pide reverificar cuando un equipo quedó fuera de servicio", async () => {
		detail = detailWith("unfit", {
			equipment: [{ id: "e1", code: "VM-1", name: "Ventilador", serial: "S1", outOfService: true }],
			checks: [
				{
					assetId: "e1",
					code: "VM-1",
					name: "Ventilador",
					stage: "execution",
					physicalState: "Bueno",
					functionalState: "No funciona",
					maintenanceReport: "OT-1",
					notes: null,
					unfit: true,
					capturedAt: "2026-12-16T14:00:00.000Z",
				},
			],
		});
		renderAt("/campo/orden/o1");
		expect(await screen.findByText(/Reverificación|reverific/i)).toBeInTheDocument();
	});
});
