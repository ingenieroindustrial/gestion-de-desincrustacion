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
 * Usuarios del personal (no pacientes). Credenciales de ingreso en el PR 6
 * (ADR 0002). `pin_hash` es el PIN de firma (PBKDF2).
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
		pinHash: text("pin_hash"),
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
	capacityMinutes: integer("capacity_minutes").notNull(),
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
