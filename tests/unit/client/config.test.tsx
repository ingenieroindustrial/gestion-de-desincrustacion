import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { router } from "../../../src/client/app/router.tsx";
import { queryClient } from "../../../src/client/auth/session.ts";
import { SETTINGS } from "../../../src/shared/settings/registry.ts";

const admin = {
	id: "u1",
	username: "admin.demo",
	fullName: "Administrador Demo",
	mustChangePassword: false,
	roles: [{ role: "admin", siteId: null, unitId: null }],
};

const settings = SETTINGS.map((d) => ({
	...d,
	value: d.defaultValue,
	isExample: true,
	source: null,
	version: 1,
	changedAt: "2026-06-12T12:00:00Z",
	changedBy: null,
}));

const calls: Array<{ url: string; method: string; body: string | undefined }> = [];
beforeEach(() => {
	queryClient.clear();
	calls.length = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			calls.push({ url, method: init?.method ?? "GET", body: init?.body as string | undefined });
			let body: unknown = {};
			if (url.endsWith("/auth/me")) body = admin;
			else if (url.endsWith("/admin/config/settings")) body = settings;
			else if (url.includes("/notifications")) body = { items: [], unread: 0, nextBefore: null };
			return new Response(JSON.stringify(body), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}),
	);
});
afterEach(() => vi.unstubAllGlobals());

describe("configuración", () => {
	it("muestra los parámetros por grupo como ejemplo y guarda una versión nueva validada", async () => {
		render(
			<RouterProvider
				router={createRouter({
					routeTree: router.routeTree,
					history: createMemoryHistory({ initialEntries: ["/admin/configuracion"] }),
				})}
			/>,
		);
		expect(await screen.findByText("Límite de luminometría")).toBeInTheDocument();
		expect(
			screen.getAllByText(/EJEMPLO — validar con el Comité de Infecciones/).length,
		).toBeGreaterThan(0);

		fireEvent.click(screen.getByRole("button", { name: "Dashboard, alertas y resumen diario" }));
		const item = (await screen.findByText("Aviso de ronda sin firmar")).closest(
			"li",
		) as HTMLElement;
		fireEvent.click(within(item).getByRole("button", { name: "Cambiar" }));
		const input = within(item).getByLabelText("Aviso de ronda sin firmar");
		fireEvent.change(input, { target: { value: "900" } });
		fireEvent.click(within(item).getByRole("button", { name: "Guardar versión nueva" }));
		expect(await within(item).findByText("El máximo es 720.")).toBeInTheDocument();
		expect(calls.some((c) => c.method === "PUT")).toBe(false);

		fireEvent.change(input, { target: { value: "12" } });
		fireEvent.click(within(item).getByRole("button", { name: "Guardar versión nueva" }));
		await vi.waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
		const put = calls.find((c) => c.method === "PUT");
		expect(put?.url).toContain("/admin/config/settings/alerts.signature_pending_hours");
		expect(JSON.parse(put?.body ?? "{}")).toEqual({ value: 12, expectedVersion: 1 });
	});
});
