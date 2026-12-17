import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sites, units } from "./catalog.ts";
import { id, timestamps } from "./common.ts";

/**
 * Usuarios del personal (no pacientes). Ingreso con usuario y contraseña
 * (ADR 0002 y 0015): `password_hash` y `pin_hash` (PIN de firma) usan PBKDF2.
 */
export const users = sqliteTable(
	"users",
	{
		id: id(),
		username: text("username").notNull(),
		email: text("email"),
		fullName: text("full_name").notNull(),
		documentType: text("document_type"),
		documentNumber: text("document_number"),
		jobTitle: text("job_title"),
		passwordHash: text("password_hash"),
		mustChangePassword: integer("must_change_password", { mode: "boolean" })
			.notNull()
			.default(true),
		passwordChangedAt: text("password_changed_at"),
		failedLogins: integer("failed_logins").notNull().default(0),
		lockedUntil: text("locked_until"),
		lastLoginAt: text("last_login_at"),
		pinHash: text("pin_hash"),
		/** Intentos fallidos del PIN de firma y bloqueo temporal (ADR 0023). */
		pinFailedAttempts: integer("pin_failed_attempts").notNull().default(0),
		pinLockedUntil: text("pin_locked_until"),
		active: integer("active", { mode: "boolean" }).notNull().default(true),
		...timestamps,
	},
	(t) => [uniqueIndex("users_username_uq").on(t.username)],
);

export const ROLE_KEYS = [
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
export type RoleKey = (typeof ROLE_KEYS)[number];

export const roles = sqliteTable("roles", {
	id: id(),
	key: text("key", { enum: ROLE_KEYS }).notNull().unique(),
	name: text("name").notNull(),
});

/** Rol con alcance opcional por sede o servicio (§2). */
export const userRoles = sqliteTable(
	"user_roles",
	{
		id: id(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id),
		roleId: text("role_id")
			.notNull()
			.references(() => roles.id),
		scopeSiteId: text("scope_site_id").references(() => sites.id),
		scopeUnitId: text("scope_unit_id").references(() => units.id),
	},
	(t) => [index("user_roles_user_idx").on(t.userId)],
);

export const crews = sqliteTable("crews", {
	id: id(),
	name: text("name").notNull(),
	siteId: text("site_id")
		.notNull()
		.references(() => sites.id),
	shift: text("shift").notNull(),
	/** Horario del turno en hora local de Bogotá (HH:MM). */
	shiftStart: text("shift_start").notNull().default("07:00"),
	shiftEnd: text("shift_end").notNull().default("19:00"),
	/** Días ISO de trabajo separados por coma (1 = lunes … 7 = domingo). */
	workDays: text("work_days").notNull().default("1,2,3,4,5,6"),
	capacityMinutes: integer("capacity_minutes").notNull(),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

export const crewMembers = sqliteTable(
	"crew_members",
	{
		crewId: text("crew_id")
			.notNull()
			.references(() => crews.id),
		userId: text("user_id")
			.notNull()
			.references(() => users.id),
	},
	(t) => [primaryKey({ columns: [t.crewId, t.userId] })],
);

/**
 * Sesiones de ingreso. El `id` es el SHA-256 del token de la cookie: si la tabla
 * se filtra, los tokens no sirven para entrar (ADR 0015).
 */
export const sessions = sqliteTable(
	"sessions",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id),
		createdAt: text("created_at").notNull(),
		expiresAt: text("expires_at").notNull(),
		lastSeenAt: text("last_seen_at").notNull(),
		ip: text("ip"),
		userAgent: text("user_agent"),
	},
	(t) => [index("sessions_user_idx").on(t.userId)],
);
