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

function mockSession(session: unknown) {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) => {
			if (!session)
				return respond(401, { title: "Sesión requerida", status: 401, code: "unauthenticated" });
			if (url.endsWith("/field/shift")) return respond(200, { date: "2026-12-16", orders: [] });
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
		const r = renderAt("/tablero");
		expect(await screen.findByRole("button", { name: "Ingresar" })).toBeInTheDocument();
		expect(r.state.location.pathname).toBe("/ingresar");
	});

	it("lleva a Biomédica a Mi turno con navegación inferior", async () => {
		mockSession(operator);
		const r = renderAt("/");
		expect(await screen.findByRole("heading", { level: 1, name: "Mi turno" })).toBeInTheDocument();
		expect(r.state.location.pathname).toBe("/campo");
		expect(screen.getByRole("link", { name: "Perfil" })).toBeInTheDocument();
	});

	it("obliga a cambiar la contraseña temporal", async () => {
		mockSession({ ...operator, mustChangePassword: true });
		const r = renderAt("/campo");
		expect(
			await screen.findByRole("heading", { level: 1, name: "Cambiar contraseña" }),
		).toBeInTheDocument();
		expect(r.state.location.pathname).toBe("/cambiar-contrasena");
	});

	it("muestra al coordinador la navegación de escritorio sin Usuarios", async () => {
		mockSession({ ...operator, roles: [{ role: "coordinator", siteId: null, unitId: null }] });
		renderAt("/");
		expect(await screen.findByRole("heading", { level: 1, name: "Tablero" })).toBeInTheDocument();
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
