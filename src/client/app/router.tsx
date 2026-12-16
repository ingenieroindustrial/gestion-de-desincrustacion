import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { DesignPage } from "../routes/design/DesignPage.tsx";
import { App } from "./App.tsx";

const rootRoute = createRootRoute({ component: Outlet });

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: App });

/** Página interna del sistema de diseño (Fase 0, §12). */
const designRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/design",
	component: DesignPage,
});

export const router = createRouter({
	routeTree: rootRoute.addChildren([indexRoute, designRoute]),
	defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}
