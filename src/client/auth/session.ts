import { QueryClient, queryOptions, useQuery } from "@tanstack/react-query";
import type { Role } from "../../shared/auth/roles.ts";
import { api, ApiProblem } from "../lib/api.ts";

export interface RoleGrant {
	role: Role;
	siteId: string | null;
	unitId: string | null;
}

export interface Session {
	id: string;
	username: string;
	fullName: string;
	mustChangePassword: boolean;
	roles: RoleGrant[];
}

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 30_000,
			retry: (count, error) =>
				!(error instanceof ApiProblem && error.status > 0 && error.status < 500) && count < 2,
		},
	},
});

/** Sesión actual; `null` si no hay sesión (401). */
export const sessionQuery = queryOptions({
	queryKey: ["session"],
	queryFn: async (): Promise<Session | null> => {
		try {
			return await api<Session>("/auth/me");
		} catch (error) {
			if (error instanceof ApiProblem && error.status === 401) return null;
			throw error;
		}
	},
	staleTime: 60_000,
});

export function useSession(): Session {
	const { data } = useQuery(sessionQuery);
	if (!data) throw new Error("useSession requiere una sesión activa.");
	return data;
}

export function rolesOf(session: Session): Role[] {
	return [...new Set(session.roles.map((g) => g.role))];
}

export async function logout() {
	try {
		await api("/auth/logout", { method: "POST" });
	} finally {
		queryClient.setQueryData(sessionQuery.queryKey, null);
		queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
		// Copias de Seguimiento y de las rondas guardadas en el teléfono (§4.3).
		await import("../offline/cache.ts").then((m) => m.clearFieldCache()).catch(() => undefined);
	}
}
