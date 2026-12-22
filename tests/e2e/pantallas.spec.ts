import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, login, orders, USERS } from "./helpers.ts";

/**
 * Fase 5: barrido de accesibilidad y diseño adaptable. Cada pantalla, en 390, 820 y 1440 px:
 * axe WCAG 2.2 AA sin violaciones y sin desborde horizontal de la página.
 * Solo en Chromium: WebKit repite los flujos, no el barrido.
 */

const WIDTHS = [390, 820, 1440] as const;

const SCREENS: { user: keyof typeof USERS | null; paths: string[] }[] = [
	{ user: null, paths: ["/ingresar", "/design"] },
	{
		user: "coordinator",
		paths: [
			"/tablero",
			"/tablero/sala",
			"/tablero/detalle?indicador=overdue",
			"/programacion",
			"/programacion/inventario",
			"/programacion/lotes",
			"/programacion/importar",
			"/programacion/exportar",
			"/notificaciones",
			"/perfil",
			"/legal",
		],
	},
	{
		user: "admin",
		paths: [
			"/ordenes",
			"/informes",
			"/catalogo",
			"/catalogo/activos",
			"/admin/usuarios",
			"/admin/configuracion",
			"/admin/configuracion/festivos",
			"/admin/firma",
			"/catalogo/importar",
			"/catalogo/etiquetas",
		],
	},
	{
		user: "biomedical",
		paths: ["/seguimiento", "/ronda", "__ronda__", "__firmada__", "__orden__", "/ronda/informe"],
	},
	{ user: "management", paths: ["/tablero"] },
];

/** Rutas que dependen de una orden de la semilla: ronda por llenar, ronda firmada y detalle. */
async function resolvePath(page: Page, path: string) {
	if (!path.startsWith("__")) return path;
	const [order] = await orders(
		page,
		path === "__ronda__" ? "statuses=scheduled&round=none" : "round=signed",
	);
	expect(order, path).toBeDefined();
	return path === "__orden__" ? `/ordenes/${order?.id}` : `/ronda/${order?.id}`;
}

/** Espera a que la pantalla termine de cargar sus datos. */
async function settle(page: Page) {
	await page.waitForLoadState("networkidle");
	// Las entradas animadas terminan antes de medir contraste.
	await page.waitForFunction(() =>
		document
			.getAnimations()
			.every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
	);
	await expect(page.getByText(/^Cargando…$/)).toHaveCount(0);
	// Las listas se atenúan un poco mientras refrescan; axe mide la vista ya cargada.
	await expect(page.locator("[class*='opacity-90']")).toHaveCount(0);
	await expect(page.locator("main, [role=main]").first()).toBeVisible();
}

async function horizontalOverflow(page: Page) {
	return page.evaluate(() => {
		const width = document.documentElement.clientWidth;
		if (document.documentElement.scrollWidth <= width + 1) return null;
		// El elemento más profundo que se sale, para que el fallo diga dónde mirar.
		const culprit = [...document.querySelectorAll("body *")]
			.filter((el) => {
				const r = el.getBoundingClientRect();
				if (r.right <= width + 1 || r.width === 0) return false;
				// Los contenedores con su propio desplazamiento horizontal no cuentan.
				for (let p = el.parentElement; p; p = p.parentElement) {
					const o = getComputedStyle(p).overflowX;
					if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return false;
				}
				return true;
			})
			.at(-1);
		return culprit
			? `${culprit.tagName.toLowerCase()}.${String(culprit.className).slice(0, 80)}`
			: `scrollWidth ${document.documentElement.scrollWidth}`;
	});
}

for (const group of SCREENS) {
	test(`pantallas de ${group.user ?? "acceso público"}: axe y sin desborde en 390, 820 y 1440 px`, async ({
		page,
	}, info) => {
		test.skip(info.project.name !== "movil", "El barrido corre una sola vez, en Chromium.");
		test.setTimeout(240_000);
		if (group.user) await login(page, USERS[group.user]);
		const paths = await Promise.all(group.paths.map((path) => resolvePath(page, path)));
		const failures: string[] = [];
		for (const width of WIDTHS) {
			await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
			for (const path of paths) {
				await page.goto(path);
				await settle(page);
				const overflow = await horizontalOverflow(page);
				if (overflow) failures.push(`${width} px ${path}: desborda (${overflow})`);
				try {
					await expectAccessible(page);
				} catch (error) {
					const detail =
						error instanceof Error ? error.message.split("\n").slice(0, 12).join(" ") : "";
					failures.push(`${width} px ${path}: axe ${detail}`);
				}
			}
		}
		expect(failures).toEqual([]);
	});
}

test("teclado: el ingreso se completa solo con el teclado y el foco se ve", async ({
	page,
}, info) => {
	test.skip(info.project.name !== "movil", "Una sola vez, en Chromium.");
	await page.goto("/ingresar");
	await page.keyboard.press("Tab");
	// El primer Tab puede caer en el enlace para saltar al contenido; se avanza hasta el usuario.
	for (let i = 0; i < 5; i++) {
		if (await page.getByLabel("Usuario").evaluate((el) => el === document.activeElement)) break;
		await page.keyboard.press("Tab");
	}
	await expect(page.getByLabel("Usuario")).toBeFocused();
	const outline = await page.getByLabel("Usuario").evaluate((el) => {
		const s = getComputedStyle(el);
		return s.outlineStyle !== "none" || s.boxShadow !== "none";
	});
	expect(outline, "foco visible en el campo Usuario").toBe(true);
	await page.keyboard.type("usuario.que.no.existe");
	await page.keyboard.press("Tab");
	await expect(page.getByLabel("Contraseña", { exact: true })).toBeFocused();
	await page.keyboard.type("una-clave-cualquiera");
	await page.keyboard.press("Enter");
	await expect(page.getByText("Usuario o contraseña incorrectos")).toBeVisible();
});

test("celular: con más de cinco destinos la barra inferior agrupa el resto en «Más»", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page, "admin.demo");
	await page.goto("/catalogo");
	const more = page.getByRole("button", { name: "Más" });
	await more.click();
	await expect(more).toHaveAttribute("aria-expanded", "true");
	await page.getByRole("link", { name: "Configuración" }).click();
	await expect(page.getByRole("heading", { level: 1, name: "Configuración" })).toBeVisible();
	await expect(more).toHaveAttribute("aria-expanded", "false");
	expect(await horizontalOverflow(page)).toBeFalsy();
});
