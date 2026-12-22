import { env } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { bootstrapAdminStatements } from "../../db/seed/admin-sql.ts";
import { uuidv7 } from "../../src/shared/ids.ts";
import { hashSecret } from "../../src/worker/security/password.ts";
import { Client, createUser } from "./helpers.ts";

async function bootstrap(username: string, password: string) {
	const statements = bootstrapAdminStatements({
		username,
		fullName: "Administrador del sistema",
		passwordHash: await hashSecret(password, 1_000),
		now: new Date().toISOString(),
		newId: () => uuidv7(),
	});
	await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
}

describe("administrador inicial de un entorno", () => {
	it("crea el administrador, que ingresa y debe cambiar la contraseña", async () => {
		await bootstrap("admin.entorno", "Kp7m-Qx3r-Tz9w");
		const response = await new Client().login("admin.entorno", "Kp7m-Qx3r-Tz9w");
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			roles: { role: string; siteId: string | null }[];
			mustChangePassword: boolean;
		};
		expect(body.mustChangePassword).toBe(true);
		// ADR 0026: el Administrador actúa con todos los roles, sin alcance.
		expect(body.roles[0]).toEqual({ role: "admin", siteId: null, unitId: null });
		expect(body.roles).toHaveLength(9);
		expect(body.roles.every((g: { siteId: unknown }) => g.siteId === null)).toBe(true);
		const roles = await env.DB.prepare("SELECT COUNT(*) AS n FROM roles").first<{ n: number }>();
		expect(roles?.n).toBeGreaterThanOrEqual(9);
	});

	it("al repetirse restablece la contraseña, desbloquea y no duplica el rol", async () => {
		await createUser({ username: "admin.repetido", password: "Vieja-Clave-1", roles: ["admin"] });
		await env.DB.prepare(
			"UPDATE users SET failed_logins = 9, locked_until = '2999-01-01T00:00:00.000Z', active = 0 WHERE username = 'admin.repetido'",
		).run();
		await bootstrap("admin.repetido", "Nueva-Clave-22");
		await bootstrap("admin.repetido", "Nueva-Clave-33");
		expect((await new Client().login("admin.repetido", "Nueva-Clave-22")).status).toBe(401);
		expect((await new Client().login("admin.repetido", "Nueva-Clave-33")).status).toBe(200);
		const grants = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM user_roles ur JOIN users u ON u.id = ur.user_id JOIN roles r ON r.id = ur.role_id WHERE u.username = 'admin.repetido' AND r.key = 'admin'",
		).first<{ n: number }>();
		expect(grants?.n).toBe(1);
	});
});
