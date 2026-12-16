import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { router } from "../../../src/client/app/router.tsx";

function renderAt(path: string) {
	const testRouter = createRouter({
		routeTree: router.routeTree,
		history: createMemoryHistory({ initialEntries: [path] }),
	});
	return render(<RouterProvider router={testRouter} />);
}

describe("rutas", () => {
	it("muestra el nombre del producto en el inicio", async () => {
		renderAt("/");
		expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(
			"Gestión de Desincrustación",
		);
	});

	it("abre la página del sistema de diseño", async () => {
		renderAt("/design");
		expect(
			await screen.findByRole("heading", { level: 1, name: "Sistema de diseño" }),
		).toBeInTheDocument();
		expect(screen.getByRole("navigation", { name: "Secciones" })).toBeInTheDocument();
	});
});
