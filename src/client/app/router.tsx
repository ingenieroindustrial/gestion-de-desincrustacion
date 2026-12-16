import { QueryClientProvider } from "@tanstack/react-query";
import {
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	redirect,
} from "@tanstack/react-router";
import { z } from "zod";
import { DESK_NAV, FIELD_NAV, homePathFor } from "../../shared/auth/roles.ts";
import { ChangePasswordPage } from "../auth/ChangePasswordPage.tsx";
import { LoginPage } from "../auth/LoginPage.tsx";
import { queryClient, rolesOf, sessionQuery } from "../auth/session.ts";
import { AdminUsersPage } from "../routes/admin/AdminUsersPage.tsx";
import { PhasePending } from "../routes/common/PhasePending.tsx";
import { ProfilePage } from "../routes/common/ProfilePage.tsx";
import { DesignPage } from "../routes/design/DesignPage.tsx";
import { Shell } from "../shell/Shell.tsx";

const rootRoute = createRootRoute({
	component: () => (
		<QueryClientProvider client={queryClient}>
			<Outlet />
		</QueryClientProvider>
	),
});

const loginRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/ingresar",
	validateSearch: z.object({ redirect: z.string().startsWith("/").optional() }),
	beforeLoad: async () => {
		const session = await queryClient.ensureQueryData(sessionQuery);
		if (session) throw redirect({ to: "/" });
	},
	component: LoginPage,
});

/** Página interna del sistema de diseño (Fase 0, §12). */
const designRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/design",
	component: DesignPage,
});

/** Todo lo que exige sesión. La autorización real la valida el servidor. */
const appRoute = createRoute({
	getParentRoute: () => rootRoute,
	id: "app",
	beforeLoad: async ({ location }) => {
		const session = await queryClient.ensureQueryData(sessionQuery);
		if (!session) throw redirect({ to: "/ingresar", search: { redirect: location.href } });
		if (session.mustChangePassword && location.pathname !== "/cambiar-contrasena") {
			throw redirect({ to: "/cambiar-contrasena" });
		}
		return { session };
	},
	component: Shell,
});

const indexRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/",
	beforeLoad: ({ context }) => {
		throw redirect({ to: homePathFor(rolesOf(context.session)) });
	},
});

const changePasswordRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/cambiar-contrasena",
	component: ChangePasswordPage,
});
const profileRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/perfil",
	component: ProfilePage,
});
const usersRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/admin/usuarios",
	component: AdminUsersPage,
});

const DESCRIPTIONS: Record<string, string> = {
	"/tablero": "Indicadores de cumplimiento, oportunidad y conformidad ATP con su tendencia.",
	"/campo": "Las órdenes asignadas a su turno, con escaneo QR, checklist y registro de lecturas.",
	"/programacion":
		"Programación manual y planes masivos con previsualización, calendario y línea de tiempo por cuadrilla.",
	"/ordenes": "Listado y seguimiento de todas las órdenes de desincrustación.",
	"/catalogo": "Sedes, pisos, servicios, activos, puntos de control y etiquetas QR.",
	"/solicitudes": "Pedidos de desincrustación ad hoc: alta de paciente aislado, brote o derrame.",
	"/informes": "Informe mensual, exportaciones y gráficos de control.",
	"/admin/configuracion":
		"Bandas de luminometría, metas, frecuencias y plantillas, versionadas y auditadas.",
	"/campo/verificaciones": "Bandeja de verificaciones biomédicas con checklist funcional y firma.",
	"/campo/entregas": "Revisión de la entrega del servicio y firma del receptor.",
};

/** Secciones planeadas. El tablero y Mi turno se reemplazan por los prototipos (PR 9 y 10). */
const pendingRoutes = [...DESK_NAV, ...FIELD_NAV]
	.filter((item) => item.to !== "/admin/usuarios" && item.to !== "/perfil")
	.map((item) =>
		createRoute({
			getParentRoute: () => appRoute,
			path: item.to,
			component: () => (
				<PhasePending
					title={item.label}
					phase={item.phase || 2}
					description={DESCRIPTIONS[item.to] ?? ""}
				/>
			),
		}),
	);

export const router = createRouter({
	routeTree: rootRoute.addChildren([
		loginRoute,
		designRoute,
		appRoute.addChildren([
			indexRoute,
			changePasswordRoute,
			profileRoute,
			usersRoute,
			...pendingRoutes,
		]),
	]),
	defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}
