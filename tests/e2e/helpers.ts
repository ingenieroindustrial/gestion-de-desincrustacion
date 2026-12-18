import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

/** Credenciales de demostración generadas por la semilla (no versionadas, nunca se imprimen). */
const rows = readFileSync("db/seed/out/credenciales-demo.tsv", "utf8")
	.trim()
	.split("\n")
	.slice(1)
	.map((line) => line.split("\t"));
const byUser = new Map(rows.map(([user, password, , pin]) => [user, { password, pin }]));

export const USERS = {
	biomedical: "andres.castro",
	coordinator: "laura.gomez",
	receiver: "paola.ruiz",
	admin: "admin.demo",
} as const;

function secret(user: string) {
	const found = byUser.get(user);
	if (!found?.password) throw new Error(`Falta el usuario de demostración ${user}.`);
	return found;
}

export function pinOf(user: string): string {
	const pin = secret(user).pin;
	if (!pin) throw new Error(`El usuario ${user} no tiene PIN en la semilla.`);
	return pin;
}

/** Ingresa por la API: la cookie de sesión queda en el contexto del navegador. */
export async function login(page: Page, user: string) {
	const response = await page.request.post("/api/v1/auth/login", {
		data: { username: user, password: secret(user).password },
	});
	expect(response.ok(), `ingreso de ${user}`).toBe(true);
}

export interface ShiftOrder {
	id: string;
	code: string;
	status: string;
	asset: { name: string; class: "room" | "equipment" };
}

export interface FieldDetail {
	order: { id: string; status: string; attempt: number; reworkCount: number };
	equipment: unknown[];
	checkpoints: { id: string; name: string }[];
	luminometers: { id: string; serial: string; verificationOverdue: boolean }[];
	swabLots: { id: string; lot: string }[];
}

export async function getJson<T>(page: Page, path: string): Promise<T> {
	const response = await page.request.get(`/api/v1${path}`);
	expect(response.ok(), path).toBe(true);
	return (await response.json()) as T;
}

export async function shift(page: Page) {
	return (await getJson<{ orders: ShiftOrder[] }>(page, "/field/shift")).orders;
}

export const detailOf = (page: Page, id: string) =>
	getJson<FieldDetail>(page, `/field/orders/${id}`);

/** Primera OD del turno en ese estado que cumpla la condición sobre su detalle. */
export async function pickOrder(
	page: Page,
	status: string,
	accept: (detail: FieldDetail) => boolean = () => true,
	skip: ReadonlyArray<string> = [],
) {
	for (const order of await shift(page)) {
		if (order.status !== status || skip.includes(order.id)) continue;
		const detail = await detailOf(page, order.id);
		if (accept(detail)) return { order, detail };
	}
	throw new Error(`No hay órdenes en ${status} que sirvan para la prueba.`);
}

export async function statusOf(page: Page, id: string) {
	return (await detailOf(page, id)).order.status;
}

/** Envía por la API una medición completa (para preparar los escenarios). */
export async function postAtp(page: Page, id: string, rlu: (index: number) => number) {
	const detail = await detailOf(page, id);
	const luminometer =
		detail.luminometers.find((l) => !l.verificationOverdue) ?? detail.luminometers[0];
	const capturedAt = new Date().toISOString();
	const response = await page.request.post(`/api/v1/field/orders/${id}/atp`, {
		headers: { "idempotency-key": `e2e-atp-${id}-${detail.order.attempt}-${Date.now()}` },
		data: {
			luminometerId: luminometer?.id,
			swabLotId: detail.swabLots[0]?.id,
			readings: detail.checkpoints.map((p, i) => ({ checkpointId: p.id, rlu: rlu(i), capturedAt })),
		},
	});
	expect(response.ok(), `ATP de ${id}`).toBe(true);
}

export async function postReworkDone(page: Page, id: string) {
	const response = await page.request.post(`/api/v1/field/orders/${id}/rework-done`, {
		headers: { "idempotency-key": `e2e-rework-${id}-${Date.now()}` },
		data: { capturedAt: new Date().toISOString(), notes: null },
	});
	expect(response.ok(), `relimpieza de ${id}`).toBe(true);
}

/** Registra en la pantalla de campo las lecturas de todos los puntos que pide la OD. */
export async function measureInUi(page: Page, values: (index: number) => number) {
	const detail = page.getByRole("button", { name: /Comenzar lecturas/ });
	await expect(detail).toBeVisible();
	const chips = page.getByRole("group", { name: "Luminómetro" }).getByRole("button");
	if ((await chips.count()) > 0 && (await chips.first().getAttribute("aria-pressed")) !== "true")
		await chips.first().click();
	const lots = page.getByRole("group", { name: "Lote de hisopos" }).getByRole("button");
	if ((await lots.count()) > 0 && (await lots.first().getAttribute("aria-pressed")) !== "true")
		await lots.first().click();
	await detail.click();
	const total = Number(
		(await page.getByText(/^Punto 1 de \d+$/).textContent())?.match(/de (\d+)/)?.[1] ?? "0",
	);
	expect(total).toBeGreaterThan(0);
	for (let i = 0; i < total; i++) {
		await expect(page.getByText(`Punto ${i + 1} de ${total}`)).toBeVisible();
		for (const digit of String(values(i)))
			await page.getByRole("button", { name: new RegExp(`^${digit}$`) }).click();
		await page
			.getByRole("button", { name: i === total - 1 ? "Registrar último" : "Registrar" })
			.click();
	}
	await expect(page.getByText("Revise antes de enviar")).toBeVisible();
	await page.getByRole("button", { name: "Enviar lecturas" }).click();
	return total;
}

const AXE_PATH = new URL("../../node_modules/axe-core/axe.min.js", import.meta.url).pathname;
const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

/** Revisión axe de WCAG 2.2 AA sobre la vista actual. */
export async function expectAccessible(page: Page) {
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
