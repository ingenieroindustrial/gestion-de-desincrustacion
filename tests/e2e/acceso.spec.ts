import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { login, USERS } from "./helpers.ts";

/**
 * Fase 5: ingreso, cuentas y permisos (ADR 0002, 0015 y 0016).
 * Cada prueba crea sus propias cuentas para no depender del orden ni bloquear a los
 * usuarios de demostración que usan los demás flujos.
 */

interface Created {
	user: { id: string; username: string };
	password: string;
}

async function createUser(
	request: APIRequestContext,
	fullName: string,
	roles: { role: string }[],
	mustChangePassword = false,
) {
	const response = await request.post("/api/v1/admin/users", {
		data: { fullName, roles, mustChangePassword },
	});
	expect(response.status(), "crear usuario").toBe(201);
	return (await response.json()) as Created;
}

async function loginInUi(page: Page, username: string, password: string) {
	await page.goto("/ingresar");
	await page.getByLabel("Usuario").fill(username);
	await page.getByLabel("Contraseña", { exact: true }).fill(password);
	await page.getByRole("button", { name: "Ingresar" }).click();
}

const suffix = () => Date.now().toString(36).slice(-5);

test("acceso: el Administrador crea una cuenta y la persona cambia la contraseña temporal", async ({
	page,
	browser,
	baseURL,
}) => {
	await login(page, USERS.admin);
	await page.goto("/admin/usuarios");
	const name = `Prueba Acceso ${suffix()}`;
	await page.getByLabel("Nombre completo").fill(name);
	await page.getByRole("checkbox", { name: "Biomédico" }).check();
	await page.getByRole("button", { name: "Crear usuario" }).click();

	// ADR 0016: el Administrador ve la contraseña una sola vez, al guardarla.
	const notice = page.getByText(/^Credenciales de /).locator("..");
	await expect(notice).toBeVisible();
	const username = (await notice.locator("dd").nth(0).textContent())?.trim() ?? "";
	const password = (await notice.locator("dd").nth(1).textContent())?.trim() ?? "";
	expect(username).toMatch(/^prueba\.acceso/);
	expect(password.length).toBeGreaterThanOrEqual(10);

	// La persona ingresa en otro navegador, sin la sesión del Administrador.
	const context = await browser.newContext(baseURL ? { baseURL } : {});
	const user = await context.newPage();
	await loginInUi(user, username, password);
	await expect(user).toHaveURL(/\/cambiar-contrasena$/);
	const next = `Nueva-${suffix()}-Clave-9`;
	await user.getByLabel("Contraseña actual", { exact: true }).fill(password);
	await user.getByLabel("Contraseña nueva", { exact: true }).fill(next);
	await user.getByLabel("Repita la contraseña nueva", { exact: true }).fill(next);
	await user.getByRole("button", { name: /Cambiar|Guardar/ }).click();
	await expect(user).not.toHaveURL(/\/cambiar-contrasena$/);

	// La contraseña temporal deja de servir.
	const old = await user.request.post("/api/v1/auth/login", { data: { username, password } });
	expect(old.status()).toBe(401);
	await context.close();
});

test("acceso: cinco intentos fallidos bloquean la cuenta y el Administrador la desbloquea", async ({
	page,
	browser,
	baseURL,
}) => {
	await login(page, USERS.admin);
	const { user, password } = await createUser(page.request, `Prueba Bloqueo ${suffix()}`, [
		{ role: "biomedical" },
	]);

	const context = await browser.newContext(baseURL ? { baseURL } : {});
	const other = await context.newPage();
	for (let i = 0; i < 5; i++) {
		await loginInUi(other, user.username, "contraseña-equivocada");
		await expect(other.getByText(/incorrectos|demasiados intentos/i)).toBeVisible();
	}
	// Con la cuenta bloqueada, ni la contraseña correcta entra.
	await loginInUi(other, user.username, password);
	await expect(other.getByText(/demasiados intentos fallidos/i)).toBeVisible();

	await page.goto("/admin/usuarios");
	const row = page.getByRole("row", { name: new RegExp(user.username) });
	await expect(row.getByText("Bloqueado")).toBeVisible();
	await row.getByRole("button", { name: "Desbloquear" }).click();
	await expect(row.getByText("Bloqueado")).toHaveCount(0);

	await loginInUi(other, user.username, password);
	await expect(other).not.toHaveURL(/\/ingresar/);
	await context.close();
});

test("permisos: cada rol solo llega a lo suyo, en el menú y en la API", async ({ page }) => {
	// Biomédica programa y llena rondas, pero no administra usuarios ni configura.
	await login(page, USERS.biomedical);
	for (const path of ["/admin/users", "/admin/config/settings", "/admin/signature-policies"]) {
		const response = await page.request.get(`/api/v1${path}`);
		expect(response.status(), `biomédico en ${path}`).toBe(403);
		expect(response.headers()["content-type"]).toContain("application/problem+json");
	}
	await page.goto("/admin/usuarios");
	await expect(page.getByRole("heading", { name: "Usuarios", exact: true })).toHaveCount(0);
	// Las pestañas del Administrador no aparecen ni abren con el enlace directo (ADR 0038).
	for (const path of ["/ordenes", "/informes", "/catalogo", "/admin/configuracion"]) {
		await page.goto(path);
		await expect(page, path).toHaveURL(/\/seguimiento$/);
	}
	for (const name of ["Órdenes", "Informes", "Catálogo", "Usuarios", "Configuración"])
		await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);

	// Gerencia consulta el tablero, no las órdenes ni la programación.
	await page.context().clearCookies();
	await login(page, USERS.management);
	for (const path of ["/work-orders", "/monthly/context", "/reports/monthly", "/admin/users"]) {
		const response = await page.request.get(`/api/v1${path}`);
		expect(response.status(), `gerencia en ${path}`).toBe(403);
	}

	// Sin sesión, la API responde 401 y la aplicación lleva al ingreso.
	await page.context().clearCookies();
	expect((await page.request.get("/api/v1/work-orders")).status()).toBe(401);
	await page.goto("/dashboard");
	await expect(page).toHaveURL(/\/ingresar/);
});
