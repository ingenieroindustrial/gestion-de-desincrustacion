import { QueryClientProvider } from "@tanstack/react-query";
import {
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	redirect,
} from "@tanstack/react-router";
import { z } from "zod";
import { isoDateSchema } from "../../shared/schemas/common.ts";
import { DESK_NAV, FIELD_NAV, homePathFor } from "../../shared/auth/roles.ts";
import { ChangePasswordPage } from "../auth/ChangePasswordPage.tsx";
import { LoginPage } from "../auth/LoginPage.tsx";
import { queryClient, rolesOf, sessionQuery } from "../auth/session.ts";
import { CatalogPage, useCatalogRoles } from "../routes/catalog/CatalogPage.tsx";
import { AssetQrPage } from "../routes/catalog/labels/AssetQrPage.tsx";
import { PhasePending } from "../routes/common/PhasePending.tsx";
import { ProfilePage } from "../routes/common/ProfilePage.tsx";
import { OrderPage } from "../routes/field/OrderPage.tsx";
import { ShiftPage } from "../routes/field/ShiftPage.tsx";
import { Shell } from "../shell/Shell.tsx";
import { lazyNamed } from "./lazy.tsx";
import { dashboardSearchSchema, drillSearchSchema } from "../routes/dashboard/api.ts";

// Pantallas de escritorio en fragmentos aparte (las de campo y el ingreso van en el principal).
const catalogSectionsModule = () => import("../routes/catalog/CatalogSections.tsx");
const versionedEditorsModule = () => import("../routes/catalog/VersionedEditors.tsx");
const AdminUsersPage = lazyNamed(
	() => import("../routes/admin/AdminUsersPage.tsx"),
	"AdminUsersPage",
);
const RequestsPage = lazyNamed(() => import("../routes/requests/RequestsPage.tsx"), "RequestsPage");
const ScheduleImportPage = lazyNamed(
	() => import("../routes/schedule/import/ScheduleImportPage.tsx"),
	"ScheduleImportPage",
);
const CalendarPage = lazyNamed(
	() => import("../routes/schedule/calendar/CalendarPage.tsx"),
	"CalendarPage",
);
const CrewTimelinePage = lazyNamed(
	() => import("../routes/schedule/calendar/CrewTimelinePage.tsx"),
	"CrewTimelinePage",
);
const BatchesPage = lazyNamed(
	() => import("../routes/schedule/plans/BatchesPage.tsx"),
	"BatchesPage",
);
const HolidaysPage = lazyNamed(
	() => import("../routes/schedule/plans/HolidaysPage.tsx"),
	"HolidaysPage",
);
const PlanWizardPage = lazyNamed(
	() => import("../routes/schedule/plans/PlanWizardPage.tsx"),
	"PlanWizardPage",
);
const SchedulePage = lazyNamed(() => import("../routes/schedule/SchedulePage.tsx"), "SchedulePage");
const ImportPage = lazyNamed(() => import("../routes/catalog/import/ImportPage.tsx"), "ImportPage");
const LabelsPage = lazyNamed(() => import("../routes/catalog/labels/LabelsPage.tsx"), "LabelsPage");
const ExportPage = lazyNamed(
	() => import("../routes/schedule/export/ExportPage.tsx"),
	"ExportPage",
);
const DashboardPage = lazyNamed(
	() => import("../routes/dashboard/DashboardPage.tsx"),
	"DashboardPage",
);
const DrillPage = lazyNamed(() => import("../routes/dashboard/DrillPage.tsx"), "DrillPage");
const SituationRoomPage = lazyNamed(
	() => import("../routes/dashboard/SituationRoomPage.tsx"),
	"SituationRoomPage",
);
const OrderDetailPage = lazyNamed(
	() => import("../routes/dashboard/OrderDetailPage.tsx"),
	"OrderDetailPage",
);
const ConfigPage = lazyNamed(() => import("../routes/admin/ConfigPage.tsx"), "ConfigPage");
const ReportsPage = lazyNamed(() => import("../routes/reports/ReportsPage.tsx"), "ReportsPage");
const NotificationsPage = lazyNamed(
	() => import("../routes/notifications/NotificationsPage.tsx"),
	"NotificationsPage",
);
const FollowUpPage = lazyNamed(
	() => import("../routes/follow-up/FollowUpPage.tsx"),
	"FollowUpPage",
);
const HandoverPage = lazyNamed(() => import("../routes/handover/HandoverPage.tsx"), "HandoverPage");
const DeliveriesPage = lazyNamed(
	() => import("../routes/handover/DeliveriesPage.tsx"),
	"DeliveriesPage",
);
const PolicyPage = lazyNamed(() => import("../routes/handover/PolicyPage.tsx"), "PolicyPage");
const VerifyPage = lazyNamed(() => import("../routes/handover/VerifyPage.tsx"), "VerifyPage");
const DesignPage = lazyNamed(() => import("../routes/design/DesignPage.tsx"), "DesignPage");
const AssetsSection = lazyNamed(catalogSectionsModule, "AssetsSection");
const CrewsSection = lazyNamed(catalogSectionsModule, "CrewsSection");
const StructureSection = lazyNamed(catalogSectionsModule, "StructureSection");
const SuppliesSection = lazyNamed(catalogSectionsModule, "SuppliesSection");
const TypesSection = lazyNamed(catalogSectionsModule, "TypesSection");
const ProtocolsSection = lazyNamed(versionedEditorsModule, "ProtocolsSection");
const TemplatesSection = lazyNamed(versionedEditorsModule, "TemplatesSection");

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

/** Verificación pública del acta por QR (ADR 0023): sin sesión ni datos personales. */
const verifyRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/verificar/$code",
	component: VerifyPage,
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

/** Tablero (§4.7): los filtros viven en la URL para compartir la vista y volver del detalle. */
const dashboardRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/tablero",
	validateSearch: dashboardSearchSchema,
	component: function Dashboard() {
		return <DashboardPage search={dashboardRoute.useSearch()} />;
	},
});
const drillRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/tablero/detalle",
	validateSearch: drillSearchSchema,
	component: function Drill() {
		return <DrillPage search={drillRoute.useSearch()} />;
	},
});
const situationRoomRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/tablero/sala",
	validateSearch: dashboardSearchSchema,
	component: function SituationRoom() {
		return <SituationRoomPage search={situationRoomRoute.useSearch()} />;
	},
});
const orderDetailRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/ordenes/$id",
	component: function OrderDetail() {
		return <OrderDetailPage id={orderDetailRoute.useParams().id} />;
	},
});
const configRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/admin/configuracion",
	component: ConfigPage,
});
const reportsRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/informes",
	component: ReportsPage,
});
const notificationsRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/notificaciones",
	component: NotificationsPage,
});

/** Campo de Biomédica (ADR 0022): Mi turno, registro de la ejecución y luminometría. */
const shiftRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/campo",
	component: ShiftPage,
});
const fieldOrderRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/campo/orden/$id",
	validateSearch: z.object({ qr: z.string().optional().catch(undefined) }),
	component: OrderPage,
});

/** Entrega al servicio con firma del receptor (Fase 3, ADR 0023). */
const handoverRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/entrega/$id",
	component: HandoverPage,
});
const deliveriesRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/campo/entregas",
	component: DeliveriesPage,
});
const signaturePolicyRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/admin/firma",
	component: PolicyPage,
});

/** Catálogo maestro (Fase 1, §4.1). */
const catalogRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/catalogo",
	component: CatalogPage,
});
const catalogIndexRoute = createRoute({
	getParentRoute: () => catalogRoute,
	path: "/",
	beforeLoad: () => {
		throw redirect({ to: "/catalogo/estructura" });
	},
});
const catalogSections = (
	[
		["estructura", StructureSection],
		["activos", AssetsSection],
		["tipos", TypesSection],
		["plantillas", TemplatesSection],
		["protocolos", ProtocolsSection],
		["insumos", SuppliesSection],
		["cuadrillas", CrewsSection],
	] as const
).map(([path, Section]) =>
	createRoute({
		getParentRoute: () => catalogRoute,
		path,
		component: () => <Section roles={useCatalogRoles()} />,
	}),
);

const catalogImportRoute = createRoute({
	getParentRoute: () => catalogRoute,
	path: "importar",
	component: () => <ImportPage roles={useCatalogRoles()} />,
});

const catalogLabelsRoute = createRoute({
	getParentRoute: () => catalogRoute,
	path: "etiquetas",
	component: LabelsPage,
});
const assetQrRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/a/$token",
	component: function AssetQr() {
		const { token } = assetQrRoute.useParams();
		return <AssetQrPage token={token} roles={useCatalogRoles()} />;
	},
});

const scheduleRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion",
	component: () => <SchedulePage roles={useCatalogRoles()} />,
});
const planWizardRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/planes/nuevo",
	component: PlanWizardPage,
});
const batchesRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/lotes",
	component: () => <BatchesPage roles={useCatalogRoles()} />,
});
const scheduleImportRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/importar",
	component: () => <ScheduleImportPage roles={useCatalogRoles()} />,
});
const calendarRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/calendario",
	component: () => <CalendarPage roles={useCatalogRoles()} />,
});
const crewTimelineRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/cuadrillas",
	component: () => <CrewTimelinePage roles={useCatalogRoles()} />,
});
const scheduleExportRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/exportar",
	validateSearch: z.object({
		siteId: z.string().optional(),
		unitId: z.string().optional(),
		crewId: z.string().optional(),
		from: isoDateSchema.optional().catch(undefined),
		to: isoDateSchema.optional().catch(undefined),
	}),
	component: function ScheduleExport() {
		return <ExportPage search={scheduleExportRoute.useSearch()} />;
	},
});
const requestsRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/solicitudes",
	component: () => <RequestsPage roles={useCatalogRoles()} />,
});
const holidaysRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/admin/configuracion/festivos",
	component: () => <HolidaysPage roles={useCatalogRoles()} />,
});
const followUpRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/seguimiento",
	validateSearch: z.object({
		vista: z.enum(["escaladas", "no-ejecutadas", "entregas"]).optional().catch(undefined),
	}),
	component: function FollowUp() {
		return <FollowUpPage view={followUpRoute.useSearch().vista ?? "escaladas"} />;
	},
});
const ordersRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/ordenes",
	component: () => <SchedulePage roles={useCatalogRoles()} mode="orders" />,
});

const DESCRIPTIONS: Record<string, string> = {
	"/programacion":
		"Programación manual y planes masivos con previsualización, calendario y línea de tiempo por cuadrilla.",
	"/ordenes": "Listado y seguimiento de todas las órdenes de desincrustación.",
	"/catalogo": "Sedes, pisos, servicios, activos, puntos de control y etiquetas QR.",
	"/solicitudes": "Pedidos de desincrustación ad hoc: alta de paciente aislado, brote o derrame.",
	"/informes": "Informe mensual, exportaciones y gráficos de control.",
	"/admin/configuracion":
		"Bandas de luminometría, metas, frecuencias y plantillas, versionadas y auditadas.",
};

/** Secciones planeadas: muestran la fase en la que llegan. */
const pendingRoutes = [...DESK_NAV, ...FIELD_NAV]
	.filter(
		(item) =>
			![
				"/admin/usuarios",
				"/perfil",
				"/campo",
				"/tablero",
				"/catalogo",
				"/programacion",
				"/ordenes",
				"/solicitudes",
				"/seguimiento",
				"/campo/entregas",
				"/admin/firma",
				"/admin/configuracion",
				"/informes",
			].includes(item.to),
	)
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
		verifyRoute,
		appRoute.addChildren([
			indexRoute,
			changePasswordRoute,
			profileRoute,
			usersRoute,
			dashboardRoute,
			drillRoute,
			situationRoomRoute,
			orderDetailRoute,
			configRoute,
			reportsRoute,
			notificationsRoute,
			shiftRoute,
			fieldOrderRoute,
			handoverRoute,
			deliveriesRoute,
			signaturePolicyRoute,
			catalogRoute.addChildren([
				catalogIndexRoute,
				...catalogSections,
				catalogImportRoute,
				catalogLabelsRoute,
			]),
			assetQrRoute,
			scheduleRoute,
			ordersRoute,
			planWizardRoute,
			batchesRoute,
			holidaysRoute,
			scheduleImportRoute,
			calendarRoute,
			crewTimelineRoute,
			scheduleExportRoute,
			requestsRoute,
			followUpRoute,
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
