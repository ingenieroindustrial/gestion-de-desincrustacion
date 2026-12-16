import type { DrizzleD1Database } from "drizzle-orm/d1";
import type * as schema from "../../db/schema/index.ts";
import type { RoleKey } from "../../db/schema/people.ts";

export type Database = DrizzleD1Database<typeof schema>;

export interface RoleGrant {
	role: RoleKey;
	siteId: string | null;
	unitId: string | null;
}

/** Usuario autenticado de la solicitud actual. */
export interface CurrentUser {
	id: string;
	username: string;
	fullName: string;
	mustChangePassword: boolean;
	roles: RoleGrant[];
	sessionId: string;
}

export interface AppEnv {
	Bindings: Env;
	Variables: {
		requestId: string;
		db: Database;
		user: CurrentUser;
	};
}
