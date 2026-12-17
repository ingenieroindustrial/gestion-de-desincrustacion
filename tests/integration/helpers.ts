import { env, exports } from "cloudflare:workers";
import { ROLE_KEYS } from "../../db/schema/people.ts";
import { hashSecret } from "../../src/worker/security/password.ts";

export const BASE = "https://gestion.example";

/** Cliente mínimo que conserva la cookie de sesión entre solicitudes. */
export class Client {
	cookie: string | undefined;

	async request(
		method: string,
		path: string,
		body?: unknown,
		options: { headers?: Record<string, string>; raw?: BodyInit } = {},
	) {
		const headers: Record<string, string> = { ...options.headers };
		if (body !== undefined) headers["content-type"] = "application/json";
		// Los navegadores envían Origin en toda escritura; la protección CSRF lo exige.
		if (method !== "GET") headers.origin = BASE;
		if (this.cookie) headers.cookie = this.cookie;
		const response = await exports.default.fetch(`${BASE}${path}`, {
			method,
			headers,
			...(body !== undefined
				? { body: JSON.stringify(body) }
				: options.raw !== undefined
					? { body: options.raw }
					: {}),
		});
		const setCookie = response.headers.get("set-cookie");
		if (setCookie) {
			const [pair] = setCookie.split(";");
			this.cookie = pair?.endsWith("=") ? undefined : pair;
		}
		return response;
	}

	login(username: string, password: string) {
		return this.request("POST", "/api/v1/auth/login", { username, password });
	}
}

let rolesSeeded = false;

/** Crea los roles (una vez por archivo) y un usuario con contraseña conocida. */
export async function createUser(options: {
	username: string;
	password: string;
	roles: (typeof ROLE_KEYS)[number][];
	mustChangePassword?: boolean;
	active?: boolean;
}) {
	if (!rolesSeeded) {
		await env.DB.batch(
			ROLE_KEYS.map((key) =>
				env.DB.prepare("INSERT OR IGNORE INTO roles (id, key, name) VALUES (?, ?, ?)").bind(
					`role-${key}`,
					key,
					key,
				),
			),
		);
		rolesSeeded = true;
	}
	const id = `user-${options.username}`;
	await env.DB.prepare(
		"INSERT INTO users (id, username, full_name, password_hash, must_change_password, active) VALUES (?, ?, ?, ?, ?, ?)",
	)
		.bind(
			id,
			options.username,
			`Persona ${options.username}`,
			await hashSecret(options.password, 1_000),
			options.mustChangePassword ? 1 : 0,
			options.active === false ? 0 : 1,
		)
		.run();
	for (const role of options.roles) {
		await env.DB.prepare("INSERT INTO user_roles (id, user_id, role_id) VALUES (?, ?, ?)")
			.bind(`${id}-${role}`, id, `role-${role}`)
			.run();
	}
	return id;
}

export async function auditActions(entityId: string): Promise<string[]> {
	const { results } = await env.DB.prepare(
		"SELECT action FROM audit_log WHERE entity_id = ? ORDER BY at, rowid",
	)
		.bind(entityId)
		.all<{ action: string }>();
	return results.map((r) => r.action);
}
