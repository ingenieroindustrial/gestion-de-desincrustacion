import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { auditActions, Client, createUser } from "./helpers.ts";

let operatorId: string;

beforeAll(async () => {
	operatorId = await createUser({
		username: "operario.uno",
		password: "Clave-Inicial-1",
		roles: ["operator"],
	});
	await createUser({
		username: "nuevo.usuario",
		password: "Temporal-2026",
		roles: ["operator"],
		mustChangePassword: true,
	});
	await createUser({
		username: "inactivo",
		password: "Clave-Inicial-1",
		roles: ["operator"],
		active: false,
	});
	await createUser({ username: "bloqueable", password: "Clave-Inicial-1", roles: ["operator"] });
});

describe("ingreso con usuario y contraseña", () => {
	it("inicia sesión, envía una cookie segura y devuelve el usuario con sus roles", async () => {
		const client = new Client();
		const response = await client.login("Operario.Uno", "Clave-Inicial-1");
		expect(response.status).toBe(200);
		const setCookie = response.headers.get("set-cookie") ?? "";
		expect(setCookie).toMatch(/^__Host-sesion=/);
		expect(setCookie).toMatch(/HttpOnly/i);
		expect(setCookie).toMatch(/Secure/i);
		expect(setCookie).toMatch(/SameSite=Strict/i);
		const body = (await response.json()) as {
			user: { username: string };
			roles: { role: string }[];
		};
		expect(body.user.username).toBe("operario.uno");
		expect(body.roles).toEqual([{ role: "operator", siteId: null, unitId: null }]);

		const me = await client.request("GET", "/api/v1/auth/me");
		expect(me.status).toBe(200);
		expect(await me.json()).toMatchObject({ username: "operario.uno", mustChangePassword: false });
	});

	it("guarda solo el hash del token de sesión", async () => {
		const client = new Client();
		await client.login("operario.uno", "Clave-Inicial-1");
		const token = client.cookie?.split("=")[1] ?? "";
		const { results } = await env.DB.prepare("SELECT id FROM sessions").all<{ id: string }>();
		expect(results.length).toBeGreaterThan(0);
		expect(results.some((r) => r.id === token)).toBe(false);
	});

	it("responde lo mismo si el usuario no existe o la contraseña es incorrecta", async () => {
		const wrongPassword = await new Client().login("operario.uno", "otra");
		const unknownUser = await new Client().login("no.existe", "otra");
		expect(wrongPassword.status).toBe(401);
		expect(unknownUser.status).toBe(401);
		expect(await wrongPassword.json()).toMatchObject({ code: "invalid_credentials" });
		expect(await unknownUser.json()).toMatchObject({ code: "invalid_credentials" });
		expect(wrongPassword.headers.get("content-type")).toContain("application/problem+json");
	});

	it("no deja entrar a usuarios inactivos", async () => {
		expect((await new Client().login("inactivo", "Clave-Inicial-1")).status).toBe(401);
	});

	it("bloquea la cuenta tras los intentos fallidos configurados", async () => {
		for (let i = 0; i < 5; i++) await new Client().login("bloqueable", "mala");
		const locked = await new Client().login("bloqueable", "Clave-Inicial-1");
		expect(locked.status).toBe(423);
		expect(await auditActions("user-bloqueable")).toContain("auth.account_locked");
	});

	it("valida el cuerpo y responde 422 con errores por campo", async () => {
		const response = await new Client().request("POST", "/api/v1/auth/login", { username: "" });
		expect(response.status).toBe(422);
		const body = (await response.json()) as { errors: Record<string, string[]> };
		expect(body.errors.username).toEqual(["Ingrese su usuario."]);
		expect(body.errors.password).toBeDefined();
	});

	it("rechaza escrituras que no son JSON", async () => {
		const { exports } = await import("cloudflare:workers");
		const response = await exports.default.fetch("https://gestion.example/api/v1/auth/login", {
			method: "POST",
			headers: { "content-type": "text/plain", origin: "https://gestion.example" },
			body: "username=x",
		});
		expect(response.status).toBe(415);
	});

	it("exige sesión en las rutas protegidas", async () => {
		const response = await new Client().request("GET", "/api/v1/auth/me");
		expect(response.status).toBe(401);
		expect(await response.json()).toMatchObject({ code: "unauthenticated" });
	});

	it("cierra la sesión y la invalida en el servidor", async () => {
		const client = new Client();
		await client.login("operario.uno", "Clave-Inicial-1");
		const cookie = client.cookie;
		expect((await client.request("POST", "/api/v1/auth/logout")).status).toBe(204);
		client.cookie = cookie;
		expect((await client.request("GET", "/api/v1/auth/me")).status).toBe(401);
		expect(await auditActions(operatorId)).toContain("auth.logout");
	});

	it("vence la sesión por inactividad", async () => {
		const client = new Client();
		await client.login("operario.uno", "Clave-Inicial-1");
		await env.DB.prepare("UPDATE sessions SET last_seen_at = '2020-01-01T00:00:00.000Z'").run();
		expect((await client.request("GET", "/api/v1/auth/me")).status).toBe(401);
	});

	it("incluye encabezados de seguridad en la API", async () => {
		const response = await new Client().request("GET", "/api/v1/health");
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(response.headers.get("x-request-id")).toBeTruthy();
	});
});

describe("cambio obligatorio de contraseña", () => {
	it("solo permite cambiar la contraseña hasta que se cambie", async () => {
		const client = new Client();
		const login = await client.login("nuevo.usuario", "Temporal-2026");
		expect(await login.json()).toMatchObject({ mustChangePassword: true });
		const blocked = await client.request("GET", "/api/v1/admin/users");
		expect(blocked.status).toBe(403);
		expect(await blocked.json()).toMatchObject({ code: "password_change_required" });

		const weak = await client.request("POST", "/api/v1/auth/change-password", {
			currentPassword: "Temporal-2026",
			newPassword: "corta",
		});
		expect(weak.status).toBe(422);

		const wrongCurrent = await client.request("POST", "/api/v1/auth/change-password", {
			currentPassword: "equivocada",
			newPassword: "Nueva-Clave-2026",
		});
		expect(wrongCurrent.status).toBe(422);

		const same = await client.request("POST", "/api/v1/auth/change-password", {
			currentPassword: "Temporal-2026",
			newPassword: "Temporal-2026",
		});
		expect(same.status).toBe(422);

		const changed = await client.request("POST", "/api/v1/auth/change-password", {
			currentPassword: "Temporal-2026",
			newPassword: "Nueva-Clave-2026",
		});
		expect(changed.status).toBe(204);
		const me = await client.request("GET", "/api/v1/auth/me");
		expect(await me.json()).toMatchObject({ mustChangePassword: false });
		expect((await new Client().login("nuevo.usuario", "Nueva-Clave-2026")).status).toBe(200);
	});
});

describe("protección CSRF", () => {
	it("rechaza escrituras desde otro origen", async () => {
		const { exports } = await import("cloudflare:workers");
		const response = await exports.default.fetch("https://gestion.example/api/v1/auth/logout", {
			method: "POST",
			headers: { origin: "https://sitio-malicioso.example" },
		});
		expect(response.status).toBe(403);
		expect(response.headers.get("content-type")).toContain("application/problem+json");
	});
});
