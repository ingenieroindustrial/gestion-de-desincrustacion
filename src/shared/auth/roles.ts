/**
 * Roles (§2) y navegación por rol. La autorización real siempre se valida en el
 * servidor; esto solo decide qué ve cada persona.
 */
export const ROLES = [
	"admin",
	"coordinator",
	"operator",
	"atp_verifier",
	"biomedical",
	"receiver",
	"quality",
	"management",
	"requester",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
	admin: "Administrador",
	coordinator: "Líder de desincrustación",
	operator: "Operario de desincrustación",
	atp_verifier: "Verificador de luminometría",
	biomedical: "Biomédico",
	receiver: "Receptor",
	quality: "Calidad y Epidemiología",
	management: "Gerencia",
	requester: "Solicitante",
};

/**
 * Roles que se asignan hoy (ADR 0028). Los demás siguen en la base para no perder el
 * historial, pero no dan acceso a ninguna sección.
 */
export const ACTIVE_ROLES = [
	"admin",
	"coordinator",
	"biomedical",
	"quality",
	"management",
] as const satisfies ReadonlyArray<Role>;

/** Quienes programan mantienen el inventario de habitaciones y equipos (ADR 0036). */
export const INVENTORY_ROLES = [
	"admin",
	"coordinator",
	"biomedical",
] as const satisfies ReadonlyArray<Role>;

export type NavIcon =
	| "dashboard"
	| "calendar"
	| "orders"
	| "followUp"
	| "round"
	| "catalog"
	| "reports"
	| "users"
	| "settings"
	| "profile";

export interface NavItem {
	to: string;
	label: string;
	/** Texto corto para la barra inferior del teléfono. */
	short: string;
	icon: NavIcon;
	roles: ReadonlyArray<Role>;
	/** Orden en la barra inferior de teléfono y tableta (ADR 0041); menor va primero. */
	mobile: number;
}

export const NAV: ReadonlyArray<NavItem> = [
	{
		to: "/dashboard",
		label: "Dashboard",
		short: "Dashboard",
		icon: "dashboard",
		roles: ACTIVE_ROLES,
		mobile: 1,
	},
	{
		to: "/programacion",
		label: "Programación",
		short: "Programación",
		icon: "calendar",
		roles: ["coordinator", "biomedical", "admin"],
		mobile: 2,
	},
	{
		to: "/ordenes",
		label: "Órdenes",
		short: "Órdenes",
		icon: "orders",
		roles: ["admin"],
		mobile: 5,
	},
	{
		to: "/seguimiento",
		label: "Seguimiento Biomédica",
		short: "Seguimiento",
		icon: "followUp",
		roles: ["coordinator", "biomedical", "admin"],
		mobile: 3,
	},
	{
		to: "/ronda",
		label: "Ronda actividades desincrustación",
		short: "Ronda",
		icon: "round",
		roles: ["coordinator", "biomedical", "quality", "admin"],
		mobile: 4,
	},
	{
		to: "/informes",
		label: "Informes",
		short: "Informes",
		icon: "reports",
		roles: ["admin"],
		mobile: 6,
	},
	{
		to: "/catalogo",
		label: "Catálogo",
		short: "Catálogo",
		icon: "catalog",
		roles: ["admin"],
		mobile: 7,
	},
	{
		to: "/admin/usuarios",
		label: "Usuarios",
		short: "Usuarios",
		icon: "users",
		roles: ["admin"],
		mobile: 8,
	},
	{
		to: "/admin/configuracion",
		label: "Configuración",
		short: "Configuración",
		icon: "settings",
		roles: ["admin"],
		mobile: 9,
	},
];

export function hasAnyRole(userRoles: ReadonlyArray<Role>, allowed: ReadonlyArray<Role>): boolean {
	return userRoles.some((role) => allowed.includes(role));
}

export function navFor(userRoles: ReadonlyArray<Role>): NavItem[] {
	return NAV.filter((item) => hasAnyRole(userRoles, item.roles));
}

/**
 * Órdenes, Informes, Catálogo, Usuarios y Configuración solo las abre el Administrador
 * (ADR 0038), tampoco con el enlace directo. El detalle de una orden sigue abierto: se llega
 * a él desde el Dashboard y la Programación.
 */
export function canOpen(pathname: string, userRoles: ReadonlyArray<Role>): boolean {
	if (userRoles.includes("admin")) return true;
	const path = pathname.replace(/\/+$/, "");
	return path !== "/ordenes" && !/^\/(informes|catalogo|admin)(\/|$)/.test(path);
}

/** Pantalla de inicio: Biomédica empieza en su seguimiento; los demás, en la primera sección. */
export function homePathFor(userRoles: ReadonlyArray<Role>): string {
	if (userRoles.includes("biomedical") && !hasAnyRole(userRoles, ["admin", "coordinator"]))
		return "/seguimiento";
	return navFor(userRoles)[0]?.to ?? "/perfil";
}
