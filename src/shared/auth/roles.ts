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
	coordinator: "Coordinación de desincrustación",
	operator: "Operario de desincrustación",
	atp_verifier: "Verificador de luminometría",
	biomedical: "Biomédico",
	receiver: "Receptor",
	quality: "Calidad y Epidemiología",
	management: "Gerencia",
	requester: "Solicitante",
};

/** Roles que trabajan en piso con teléfono o tablet (§5.7). */
export const FIELD_ROLES: ReadonlySet<Role> = new Set([
	"operator",
	"atp_verifier",
	"biomedical",
	"receiver",
]);

export type NavIcon =
	| "dashboard"
	| "calendar"
	| "orders"
	| "catalog"
	| "reports"
	| "users"
	| "settings"
	| "requests"
	| "shift"
	| "biomed"
	| "handover"
	| "followUp"
	| "signature"
	| "profile";

export interface NavItem {
	to: string;
	label: string;
	icon: NavIcon;
	roles: ReadonlyArray<Role>;
	/** Fase del plan (§12) en la que la sección queda disponible; 0 = ya disponible. */
	phase: number;
}

export const DESK_NAV: ReadonlyArray<NavItem> = [
	{
		to: "/tablero",
		label: "Tablero",
		icon: "dashboard",
		roles: ["coordinator", "quality", "management", "admin"],
		phase: 0,
	},
	{
		to: "/programacion",
		label: "Programación",
		icon: "calendar",
		roles: ["coordinator", "admin"],
		phase: 0,
	},
	{
		to: "/ordenes",
		label: "Órdenes",
		icon: "orders",
		roles: ["coordinator", "quality", "admin"],
		phase: 0,
	},
	{
		to: "/seguimiento",
		label: "Seguimiento",
		icon: "followUp",
		roles: ["coordinator", "admin"],
		phase: 0,
	},
	{
		to: "/catalogo",
		label: "Catálogo",
		icon: "catalog",
		roles: ["coordinator", "quality", "admin"],
		phase: 0,
	},
	{
		to: "/solicitudes",
		label: "Solicitudes",
		icon: "requests",
		roles: ["requester", "coordinator"],
		phase: 0,
	},
	// Quien tiene un rol de escritorio y también Biomédico (por ejemplo, el Administrador, ADR 0026).
	{ to: "/campo", label: "Mi turno", icon: "shift", roles: ["biomedical"], phase: 0 },
	{
		to: "/campo/entregas",
		label: "Entregas",
		icon: "handover",
		roles: ["receiver", "biomedical"],
		phase: 0,
	},
	{
		to: "/informes",
		label: "Informes",
		icon: "reports",
		roles: ["coordinator", "quality", "management", "admin"],
		phase: 0,
	},
	{ to: "/admin/usuarios", label: "Usuarios", icon: "users", roles: ["admin"], phase: 0 },
	{ to: "/admin/firma", label: "Política de firma", icon: "signature", roles: ["admin"], phase: 3 },
	{
		to: "/admin/configuracion",
		label: "Configuración",
		icon: "settings",
		roles: ["admin", "quality"],
		phase: 0,
	},
];

export const FIELD_NAV: ReadonlyArray<NavItem> = [
	// ADR 0022: el responsable de Biomédica hace todo el registro de campo; el operario no usa la app.
	{ to: "/campo", label: "Mi turno", icon: "shift", roles: ["biomedical"], phase: 2 },
	{
		to: "/campo/entregas",
		label: "Entregas",
		icon: "handover",
		roles: ["biomedical", "receiver"],
		phase: 0,
	},
	{ to: "/perfil", label: "Perfil", icon: "profile", roles: ROLES, phase: 0 },
];

export function hasAnyRole(userRoles: ReadonlyArray<Role>, allowed: ReadonlyArray<Role>): boolean {
	return userRoles.some((role) => allowed.includes(role));
}

/** Escritorio si tiene algún rol de escritorio; campo si solo tiene roles de piso. */
export function shellFor(userRoles: ReadonlyArray<Role>): "desk" | "field" {
	return userRoles.length > 0 && userRoles.every((role) => FIELD_ROLES.has(role))
		? "field"
		: "desk";
}

export function navFor(userRoles: ReadonlyArray<Role>): NavItem[] {
	const items = shellFor(userRoles) === "field" ? FIELD_NAV : DESK_NAV;
	return items.filter((item) => hasAnyRole(userRoles, item.roles));
}

/** Pantalla de inicio según el rol. */
export function homePathFor(userRoles: ReadonlyArray<Role>): string {
	return navFor(userRoles)[0]?.to ?? "/perfil";
}
