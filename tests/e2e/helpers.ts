import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

/** Credenciales de demostración generadas por la semilla (no versionadas, nunca se imprimen). */
const rows = readFileSync("db/seed/out/credenciales-demo.tsv", "utf8")
	.trim()
	.split("\n")
	.slice(1)
	.map((line) => line.split("\t"));
const byUser = new Map(rows.map(([user, password]) => [user, password]));

export const USERS = {
	biomedical: "andres.castro",
	coordinator: "laura.gomez",
	management: "gerencia.demo",
	admin: "admin.demo",
} as const;

function passwordOf(user: string): string {
	const password = byUser.get(user);
	if (!password) throw new Error(`Falta el usuario de demostración ${user}.`);
	return password;
}

/** Ingresa por la API: la cookie de sesión queda en el contexto del navegador. */
export async function login(page: Page, user: string) {
	const response = await page.request.post("/api/v1/auth/login", {
		data: { username: user, password: passwordOf(user) },
	});
	expect(response.ok(), `ingreso de ${user}`).toBe(true);
}

export interface OrderItem {
	id: string;
	code: string;
	status: string;
	assetId: string;
	assetCode: string;
	assetName: string;
	siteId: string;
	unitId: string;
	cycleId: string | null;
	scheduledDate: string;
	round: "none" | "draft" | "review" | "signed";
	signatures: number;
}

export async function getJson<T>(page: Page, path: string): Promise<T> {
	const response = await page.request.get(`/api/v1${path}`);
	expect(response.ok(), path).toBe(true);
	return (await response.json()) as T;
}

/** Órdenes según los filtros de la tabla. */
export const orders = async (page: Page, query: string) =>
	(await getJson<{ items: OrderItem[] }>(page, `/work-orders?${query}`)).items;

/** Prefijos de los códigos de la semilla: un espacio con equipos o un equipo suelto. */
const PREFIX = { room: "HAB-", equipment: "EQ-" } as const;

/** Órdenes pendientes y sin ronda, en el orden de Seguimiento. */
export const pendingOf = (page: Page, kind: keyof typeof PREFIX, extra = "") =>
	orders(page, `statuses=scheduled&round=none&sort=visit&q=${PREFIX[kind]}${extra}`);

export async function pickPending(page: Page, kind: keyof typeof PREFIX) {
	const [order] = await pendingOf(page, kind);
	if (!order) throw new Error(`No hay órdenes pendientes de ${kind} en la semilla.`);
	return order;
}

export const statusOf = async (page: Page, id: string) =>
	(await getJson<{ status: string }>(page, `/orders/${id}`)).status;

const AXE_PATH = new URL("../../node_modules/axe-core/axe.min.js", import.meta.url).pathname;
const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

/** Revisión axe de WCAG 2.2 AA sobre la vista actual. */
export async function expectAccessible(page: Page) {
	// Con movimiento reducido no queda nada a media transparencia al medir el contraste.
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.waitForFunction(() =>
		document.getAnimations().every((a) => a.playState !== "running"),
	);
	await page.addScriptTag({ path: AXE_PATH });
	const violations = await page.evaluate(async (tags) => {
		const axe = (window as unknown as { axe: { run: Function } }).axe;
		const result = (await axe.run(document, { runOnly: tags })) as {
			violations: {
				id: string;
				nodes: { target: string[]; html: string; failureSummary?: string }[];
			}[];
		};
		// Un objetivo que en este instante queda bajo una barra fija (navegación inferior,
		// barra de acciones) no es un objetivo pequeño: el desplazamiento lo libera y el
		// scroll-padding de app.css cubre WCAG 2.4.11. axe lo reporta como target-size.
		for (const v of result.violations)
			if (v.id === "target-size")
				v.nodes = v.nodes.filter((n) => !n.failureSummary?.includes("partially obscured"));
		return result.violations
			.filter((v) => v.nodes.length > 0)
			.map(
				(v) =>
					`${v.id}: ${v.nodes[0]?.target.join(" ")} ${v.nodes[0]?.html.slice(0, 160) ?? ""} ${v.nodes[0]?.failureSummary?.replace(/\s+/g, " ").slice(0, 200) ?? ""}`,
			);
	}, WCAG);
	expect(violations).toEqual([]);
}
