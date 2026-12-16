import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { auditActions, Client, createUser } from "./helpers.ts";

const admin = new Client();
let adminId: string;

interface UserBody {
	id: string;
	username: string;
	mustChangePassword: boolean;
	active: boolean;
	roles: { role: string; siteId: string | null; unitId: string | null }[];
}

beforeAll(async () => {
	adminId = await createUser({
		username: "admin.prueba",
		password: "Admin-Clave-1",
		roles: ["admin"],
	});
	await createUser({ username: "coordinadora", password: "Coord-Clave-1", roles: ["coordinator"] });
	await env.DB.prepare("INSERT INTO sites (id, name) VALUES ('site-kennedy', 'Kennedy')").run();
	expect((await admin.login("admin.prueba", "Admin-Clave-1")).status).toBe(200);
});

describe("administración de usuarios", () => {
	it("solo el Administrador puede entrar", async () => {
		const coordinator = new Client();
		await coordinator.login("coordinadora", "Coord-Clave-1");
		const response = await coordinator.request("GET", "/api/v1/admin/users");
		expect(response.status).toBe(403);
		expect(await response.json()).toMatchObject({ code: "forbidden" });
	});

	it("crea un usuario con usuario y contraseña generados y obliga a cambiarla", async () => {
		const response = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Diana Pérez Gómez",
			roles: [{ role: "operator", siteId: "site-kennedy" }],
		});
		expect(response.status).toBe(201);
		const body = (await response.json()) as { user: UserBody; password: string };
		expect(body.user.username).toBe("diana.perez");
		expect(body.user.mustChangePassword).toBe(true);
		expect(body.user.roles).toEqual([{ role: "operator", siteId: "site-kennedy", unitId: null }]);
		expect(body.password).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
		expect(JSON.stringify(body)).not.toContain("pbkdf2");

		const person = new Client();
		const login = await person.login("diana.perez", body.password);
		expect(await login.json()).toMatchObject({ mustChangePassword: true });
		expect(await auditActions(body.user.id)).toEqual(["user.created", "auth.login"]);
	});

	it("evita usuarios repetidos y acepta un usuario elegido por el Administrador", async () => {
		const second = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Diana Pérez Rojas",
			roles: [{ role: "operator" }],
		});
		expect(((await second.json()) as { user: UserBody }).user.username).toBe("diana.perez2");

		const chosen = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Jorge Méndez",
			username: "JMENDEZ",
			password: "Jorge-Clave-2026",
			mustChangePassword: false,
			roles: [{ role: "biomedical" }],
		});
		const body = (await chosen.json()) as { user: UserBody; password: string };
		expect(body.user.username).toBe("jmendez");
		// El Administrador ve la contraseña que asignó, y puede no exigir el cambio.
		expect(body.password).toBe("Jorge-Clave-2026");
		expect(body.user.mustChangePassword).toBe(false);
		const jorge = await new Client().login("jmendez", "Jorge-Clave-2026");
		expect(await jorge.json()).toMatchObject({ mustChangePassword: false });

		const duplicate = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Otro Jorge",
			username: "jmendez",
			roles: [{ role: "operator" }],
		});
		expect(duplicate.status).toBe(409);
	});

	it("valida roles, usuario y contraseña", async () => {
		const response = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Sin Rol",
			username: "no válido",
			password: "corta",
			roles: [],
		});
		expect(response.status).toBe(422);
		const body = (await response.json()) as { errors: Record<string, string[]> };
		expect(Object.keys(body.errors).sort()).toEqual(["roles", "username"]);

		const weak = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Clave Débil",
			password: "corta",
			roles: [{ role: "operator" }],
		});
		expect(weak.status).toBe(422);
		expect(
			((await weak.json()) as { errors: Record<string, string[]> }).errors.password,
		).toBeDefined();
	});

	it("lista usuarios con sus roles y sin hashes", async () => {
		const response = await admin.request("GET", "/api/v1/admin/users");
		const list = (await response.json()) as UserBody[];
		expect(list.find((u) => u.username === "admin.prueba")?.roles).toEqual([
			{ role: "admin", siteId: null, unitId: null },
		]);
		expect(JSON.stringify(list)).not.toMatch(/pbkdf2|password_hash|passwordHash/);
	});

	it("cambia el usuario, restablece la contraseña y cierra las sesiones abiertas", async () => {
		const created = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Sandra López",
			password: "Sandra-Clave-1",
			roles: [{ role: "receiver" }],
		});
		const { user } = (await created.json()) as { user: UserBody };
		const sandra = new Client();
		await sandra.login("sandra.lopez", "Sandra-Clave-1");

		const renamed = await admin.request("PATCH", `/api/v1/admin/users/${user.id}`, {
			username: "slopez",
		});
		expect(((await renamed.json()) as UserBody).username).toBe("slopez");

		const reset = await admin.request("POST", `/api/v1/admin/users/${user.id}/password`, {});
		const { password } = (await reset.json()) as { password: string };
		expect(password).toBeTruthy();
		expect((await sandra.request("GET", "/api/v1/auth/me")).status).toBe(401);
		expect((await new Client().login("slopez", password)).status).toBe(200);
		expect(await auditActions(user.id)).toEqual(
			expect.arrayContaining(["user.updated", "user.password_reset"]),
		);

		// Asignar una contraseña elegida sin exigir cambio; la bitácora no la guarda.
		const chosen = await admin.request("POST", `/api/v1/admin/users/${user.id}/password`, {
			password: "Sandra-Nueva-77",
			mustChangePassword: false,
		});
		expect(await chosen.json()).toEqual({ password: "Sandra-Nueva-77", mustChangePassword: false });
		const login = await new Client().login("slopez", "Sandra-Nueva-77");
		expect(await login.json()).toMatchObject({ mustChangePassword: false });
		const { results } = await env.DB.prepare("SELECT diff_json FROM audit_log WHERE entity_id = ?")
			.bind(user.id)
			.all();
		expect(JSON.stringify(results)).not.toContain("Sandra-Nueva-77");

		const toggled = await admin.request("PATCH", `/api/v1/admin/users/${user.id}`, {
			mustChangePassword: true,
		});
		expect(((await toggled.json()) as UserBody).mustChangePassword).toBe(true);
	});

	it("desactiva un usuario y cierra sus sesiones", async () => {
		const created = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Paola Ruiz",
			password: "Paola-Clave-1",
			roles: [{ role: "quality" }],
		});
		const { user } = (await created.json()) as { user: UserBody };
		const paola = new Client();
		await paola.login("paola.ruiz", "Paola-Clave-1");
		await admin.request("PATCH", `/api/v1/admin/users/${user.id}`, { active: false });
		expect((await paola.request("GET", "/api/v1/auth/me")).status).toBe(401);
		expect((await new Client().login("paola.ruiz", "Paola-Clave-1")).status).toBe(401);
	});

	it("reemplaza los roles y desbloquea cuentas", async () => {
		const created = await admin.request("POST", "/api/v1/admin/users", {
			fullName: "Andrés Castro",
			password: "Andres-Clave-1",
			roles: [{ role: "operator" }],
		});
		const { user } = (await created.json()) as { user: UserBody };
		const roles = await admin.request("PUT", `/api/v1/admin/users/${user.id}/roles`, {
			roles: [{ role: "atp_verifier" }, { role: "operator", siteId: "site-kennedy" }],
		});
		expect(await roles.json()).toHaveLength(2);

		for (let i = 0; i < 5; i++) await new Client().login("andres.castro", "mala");
		expect((await new Client().login("andres.castro", "Andres-Clave-1")).status).toBe(423);
		expect((await admin.request("POST", `/api/v1/admin/users/${user.id}/unlock`)).status).toBe(204);
		expect((await new Client().login("andres.castro", "Andres-Clave-1")).status).toBe(200);
	});

	it("impide que el Administrador se bloquee a sí mismo", async () => {
		const deactivate = await admin.request("PATCH", `/api/v1/admin/users/${adminId}`, {
			active: false,
		});
		expect(deactivate.status).toBe(409);
		const removeAdmin = await admin.request("PUT", `/api/v1/admin/users/${adminId}/roles`, {
			roles: [{ role: "quality" }],
		});
		expect(removeAdmin.status).toBe(409);
	});

	it("responde 404 para usuarios inexistentes", async () => {
		const response = await admin.request("PATCH", "/api/v1/admin/users/no-existe", {
			fullName: "Nadie Aquí",
		});
		expect(response.status).toBe(404);
	});
});
