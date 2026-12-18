import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { login, USERS } from "./helpers.ts";

/**
 * Fase 5: ingreso, cuentas y permisos (ADR 0002, 0015 y 0016) y solicitudes de servicio.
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
	await page.getByLabel("Contraseña").fill(password);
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
	await user.getByLabel("Contraseña actual").fill(password);
	await user.getByLabel("Contraseña nueva", { exact: true }).fill(next);
	await user.getByLabel("Repita la contraseña nueva").fill(next);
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
	// Biomédica no administra usuarios, ni configura, ni programa.
	await login(page, USERS.biomedical);
	for (const path of ["/admin/users", "/admin/config", "/schedule-batches", "/requests"]) {
		const response = await page.request.get(`/api/v1${path}`);
		expect(response.status(), `biomédico en ${path}`).toBe(403);
		expect(response.headers()["content-type"]).toContain("application/problem+json");
	}
	await page.goto("/admin/usuarios");
	await expect(page.getByRole("heading", { name: "Usuarios", exact: true })).toHaveCount(0);

	// El receptor-solicitante no ve el tablero ni el campo.
	await page.context().clearCookies();
	await login(page, USERS.receiver);
	for (const path of ["/dashboard/summary", "/field/shift", "/admin/users"]) {
		const response = await page.request.get(`/api/v1${path}`);
		expect([403, 404], `receptor en ${path}`).toContain(response.status());
	}

	// Sin sesión, la API responde 401 y la aplicación lleva al ingreso.
	await page.context().clearCookies();
	expect((await page.request.get("/api/v1/field/shift")).status()).toBe(401);
	await page.goto("/tablero");
	await expect(page).toHaveURL(/\/ingresar/);
});

test("solicitudes: el jefe de servicio pide, Coordinación aprueba y se crea la orden", async ({
	page,
}) => {
	await login(page, USERS.receiver);
	await page.goto("/solicitudes");
	await page.getByRole("button", { name: "Nueva solicitud" }).click();
	const dialog = page.getByRole("dialog", { name: "Nueva solicitud" });
	const places = dialog.getByRole("group", { name: "Lugar o equipo" }).getByRole("radio");
	await expect(places.first()).toBeVisible();
	// Usa un activo sin solicitud pendiente: si ya la tiene, la API responde 409 y se prueba el siguiente.
	const count = await places.count();
	let asset = "";
	for (let i = 0; i < count && !asset; i++) {
		const radio = places.nth(i);
		await radio.check();
		await dialog.getByLabel("¿Qué pasó?").fill("Derrame en la habitación durante la ronda.");
		await dialog.getByRole("button", { name: "Enviar solicitud" }).click();
		const outcome = await Promise.race([
			dialog.waitFor({ state: "detached" }).then(() => "ok"),
			dialog
				.getByText("Ya hay una solicitud pendiente")
				.waitFor()
				.then(() => "pending"),
		]);
		if (outcome === "ok") asset = "ok";
	}
	expect(asset, "algún activo sin solicitud pendiente").toBe("ok");

	await page.context().clearCookies();
	await login(page, USERS.coordinator);
	await page.goto("/solicitudes");
	const card = page
		.getByText("Derrame en la habitación durante la ronda.")
		.first()
		.locator("xpath=ancestor::li[1]");
	await card.getByRole("button", { name: "Aprobar y programar" }).click();
	const approve = page.getByRole("dialog", { name: "Aprobar y programar" });
	await approve.getByRole("button", { name: "Crear la orden" }).click();
	await expect(approve).toHaveCount(0);

	await page.context().clearCookies();
	await login(page, USERS.receiver);
	await page.goto("/solicitudes");
	await page.getByRole("radio", { name: "Aprobadas" }).check({ force: true });
	await expect(page.getByText(/Aprobada por .*: orden DES-/).first()).toBeVisible();
});
