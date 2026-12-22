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
import { canOpen, homePathFor } from "../../shared/auth/roles.ts";
import { ChangePasswordPage } from "../auth/ChangePasswordPage.tsx";
import { LoginPage } from "../auth/LoginPage.tsx";
import { queryClient, rolesOf, sessionQuery } from "../auth/session.ts";
import { CatalogPage, useCatalogRoles } from "../routes/catalog/CatalogPage.tsx";
import { AssetQrPage } from "../routes/catalog/labels/AssetQrPage.tsx";
import { ProfilePage } from "../routes/common/ProfilePage.tsx";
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
const ScheduleImportPage = lazyNamed(
	() => import("../routes/schedule/import/ScheduleImportPage.tsx"),
	"ScheduleImportPage",
);
const BatchesPage = lazyNamed(
	() => import("../routes/schedule/plans/BatchesPage.tsx"),
	"BatchesPage",
);
const HolidaysPage = lazyNamed(
	() => import("../routes/schedule/plans/HolidaysPage.tsx"),
	"HolidaysPage",
);
const LegalPage = lazyNamed(() => import("../routes/common/LegalPage.tsx"), "LegalPage");
const InventoryPage = lazyNamed(
	() => import("../routes/schedule/InventoryPage.tsx"),
	"InventoryPage",
);
const MonthPage = lazyNamed(() => import("../routes/schedule/MonthPage.tsx"), "MonthPage");
const OrdersPage = lazyNamed(() => import("../routes/schedule/OrdersPage.tsx"), "OrdersPage");
const RoundsPage = lazyNamed(() => import("../routes/round/RoundsPage.tsx"), "RoundsPage");
const RoundPage = lazyNamed(() => import("../routes/round/RoundPage.tsx"), "RoundPage");
const RoundReportPage = lazyNamed(
	() => import("../routes/round/RoundReportPage.tsx"),
	"RoundReportPage",
);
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
const PolicyPage = lazyNamed(() => import("../routes/admin/PolicyPage.tsx"), "PolicyPage");
const DesignPage = lazyNamed(() => import("../routes/design/DesignPage.tsx"), "DesignPage");
const AssetsSection = lazyNamed(catalogSectionsModule, "AssetsSection");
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
		if (!canOpen(location.pathname, rolesOf(session))) throw redirect({ to: "/" });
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
const legalRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/legal",
	component: () => <LegalPage />,
});
const usersRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/admin/usuarios",
	component: AdminUsersPage,
});

/** Dashboard (§4.7): los filtros viven en la URL para compartir la vista y volver del detalle. */
const dashboardRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/dashboard",
	validateSearch: dashboardSearchSchema,
	component: function Dashboard() {
		return <DashboardPage search={dashboardRoute.useSearch()} />;
	},
});
const drillRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/dashboard/detalle",
	validateSearch: drillSearchSchema,
	component: function Drill() {
		return <DrillPage search={drillRoute.useSearch()} />;
	},
});
/** Enlaces guardados antes de que el Tablero se llamara Dashboard (ADR 0041). */
const oldDashboardRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/tablero",
	beforeLoad: () => {
		throw redirect({ to: "/dashboard" });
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
	component: () => <MonthPage />,
});
const inventoryRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/inventario",
	validateSearch: z.object({
		ver: z.enum(["habitaciones", "equipos"]).optional().catch(undefined),
		buscar: z.string().optional().catch(undefined),
	}),
	component: function Inventory() {
		const { buscar, ver } = inventoryRoute.useSearch();
		const navigate = inventoryRoute.useNavigate();
		return (
			<InventoryPage
				key={buscar}
				initialSearch={buscar ?? ""}
				assetClass={ver === "equipos" ? "equipment" : "room"}
				onClass={(c) =>
					void navigate({
						search: { ver: c === "room" ? "habitaciones" : "equipos" },
						replace: true,
						resetScroll: false,
					})
				}
			/>
		);
	},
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
const scheduleExportRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/programacion/exportar",
	validateSearch: z.object({
		siteId: z.string().optional(),
		unitId: z.string().optional(),
		from: isoDateSchema.optional().catch(undefined),
		to: isoDateSchema.optional().catch(undefined),
	}),
	component: function ScheduleExport() {
		return <ExportPage search={scheduleExportRoute.useSearch()} />;
	},
});
const holidaysRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/admin/configuracion/festivos",
	component: () => <HolidaysPage roles={useCatalogRoles()} />,
});
/** Seguimiento Biomédica: qué está pendiente, qué se venció y qué ya se realizó (ADR 0028). */
const followUpRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/seguimiento",
	component: FollowUpPage,
});
const ordersRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/ordenes",
	component: () => <OrdersPage roles={useCatalogRoles()} />,
});

/** Ronda de actividades de desincrustación (ADR 0029). */
const roundsRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/ronda",
	validateSearch: z.object({ ver: z.enum(["fill", "sign", "signed"]).optional().catch(undefined) }),
	component: function Rounds() {
		const { ver } = roundsRoute.useSearch();
		return <RoundsPage key={ver} initialView={ver ?? "fill"} />;
	},
});
const roundRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/ronda/$id",
	component: function Round() {
		const { id } = roundRoute.useParams();
		return <RoundPage key={id} id={id} />;
	},
});
const roundReportRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/ronda/informe",
	validateSearch: z.object({
		ids: z.string().optional().catch(undefined),
		siteId: z.string().optional().catch(undefined),
		unitId: z.string().optional().catch(undefined),
		assetClass: z.enum(["room", "equipment"]).optional().catch(undefined),
		from: isoDateSchema.optional().catch(undefined),
		to: isoDateSchema.optional().catch(undefined),
		view: z.enum(["visits", "missing", "unsigned", "sheets"]).optional().catch(undefined),
		roomId: z.string().optional().catch(undefined),
	}),
	component: function RoundReport() {
		const navigate = roundReportRoute.useNavigate();
		return (
			<RoundReportPage
				search={roundReportRoute.useSearch()}
				onSearch={(patch) =>
					void navigate({ search: (s) => ({ ...s, ...patch }), replace: true, resetScroll: false })
				}
			/>
		);
	},
});

export const router = createRouter({
	routeTree: rootRoute.addChildren([
		loginRoute,
		designRoute,
		appRoute.addChildren([
			indexRoute,
			changePasswordRoute,
			profileRoute,
			legalRoute,
			usersRoute,
			dashboardRoute,
			drillRoute,
			oldDashboardRoute,
			orderDetailRoute,
			configRoute,
			reportsRoute,
			notificationsRoute,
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
			inventoryRoute,
			batchesRoute,
			holidaysRoute,
			scheduleImportRoute,
			scheduleExportRoute,
			followUpRoute,
			roundsRoute,
			roundReportRoute,
			roundRoute,
		]),
	]),
	defaultPreload: "intent",
	// Con red lenta se ve que la app está abriendo, no una pantalla vacía.
	defaultPendingComponent: () => (
		<p role="status" className="p-6 text-graphite">
			Cargando…
		</p>
	),
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}
