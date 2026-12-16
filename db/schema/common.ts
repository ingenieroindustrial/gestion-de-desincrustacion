import { sql } from "drizzle-orm";
import { text } from "drizzle-orm/sqlite-core";

/** Columnas comunes a todas las tablas (§7): tiempos ISO 8601 en UTC y autor. */
export const timestamps = {
	createdAt: text("created_at")
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
	updatedAt: text("updated_at")
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
	createdBy: text("created_by"),
};

export const id = () => text("id").primaryKey();
