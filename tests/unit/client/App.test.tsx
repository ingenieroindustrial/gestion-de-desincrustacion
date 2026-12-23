import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { router } from "../../../src/client/app/router.tsx";
import { queryClient } from "../../../src/client/auth/session.ts";

function respond(status: number, body: unknown) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
	});
}

const progress = {
	siteId: "s1",
	today: "2026-12-16",
	goal: 11,
	days: 45,
	cycles: [],
	cycle: { id: "c1", startsOn: "2026-12-01", endsOn: "2027-01-14", total: 20, done: 20 },
	doneToday: 0,
	cycleDoneToday: 0,
	doneByDay: [],
	holidays: [],
};

function mockSession(session: unknown) {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) => {
			if (!session)
				return respond(401, { title: "Sesión requerida", status: 401, code: "unauthenticated" });
			if (url.includes("/work-orders/summary"))
				return respond(200, {
					today: "2026-12-16",
					counts: { overdue: 0, pending: 0, urgent: 0, unsigned: 0, unfilled: 0 },
				});
			if (url.includes("/cycles/progress")) return respond(200, progress);
			if (url.includes("/catalog/")) return respond(200, []);
			if (url.includes("/work-orders?"))
				return respond(200, { items: [], nextCursor: null, total: 0 });
			return respond(200, session);
		}),
	);
}

function renderAt(path: string) {
	const testRouter = createRouter({
		routeTree: router.routeTree,
		history: createMemoryHistory({ initialEntries: [path] }),
	});
	render(<RouterProvider router={testRouter} />);
	return testRouter;
}

const operator = {
	id: "u1",
	username: "carlos.rojas",
	fullName: "Carlos Rojas",
	mustChangePassword: false,
	roles: [{ role: "biomedical", siteId: null, unitId: null }],
};

beforeEach(() => queryClient.clear());
afterEach(() => vi.unstubAllGlobals());

describe("rutas y sesión", () => {
	it("envía al ingreso a quien no tiene sesión", async () => {
		mockSession(null);
		const r = renderAt("/dashboard");
		expect(await screen.findByRole("button", { name: "Ingresar" })).toBeInTheDocument();
		expect(r.state.location.pathname).toBe("/ingresar");
	});

	it("lleva a Biomédica a su seguimiento, sin las secciones retiradas", async () => {
		mockSession(operator);
		const r = renderAt("/");
		expect(
			await screen.findByRole("heading", { level: 1, name: "Seguimiento Biomédica" }),
		).toBeInTheDocument();
		expect(r.state.location.pathname).toBe("/seguimiento");
		expect(await screen.findByText("No hay áreas pendientes")).toBeInTheDocument();
		expect(screen.getByText("Todas las áreas quedaron realizadas.")).toBeInTheDocument();
		expect(
			screen.getAllByRole("link", { name: "Ronda actividades desincrustación" }).length,
		).toBeGreaterThan(0);
		for (const gone of [/Mi turno/, /Solicitudes/, /Entregas/, /Cuadrillas/])
			expect(screen.queryByRole("link", { name: gone })).toBeNull();
	});

	it("obliga a cambiar la contraseña temporal", async () => {
		mockSession({ ...operator, mustChangePassword: true });
		const r = renderAt("/seguimiento");
		expect(
			await screen.findByRole("heading", { level: 1, name: "Cambiar contraseña" }),
		).toBeInTheDocument();
		expect(r.state.location.pathname).toBe("/cambiar-contrasena");
	});

	it("muestra al coordinador la navegación de escritorio sin Usuarios", async () => {
		mockSession({ ...operator, roles: [{ role: "coordinator", siteId: null, unitId: null }] });
		renderAt("/");
		expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
		expect(screen.getAllByRole("link", { name: /Programación/ }).length).toBeGreaterThan(0);
		expect(screen.queryByRole("link", { name: /Usuarios/ })).toBeNull();
	});

	it("abre la página del sistema de diseño sin sesión", async () => {
		mockSession(null);
		renderAt("/design");
		expect(
			await screen.findByRole("heading", { level: 1, name: "Sistema de diseño" }),
		).toBeInTheDocument();
	});
});
