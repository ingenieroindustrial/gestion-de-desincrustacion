import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import {
	expectAccessible,
	getJson,
	login,
	pickOrder,
	postAtp,
	statusOf,
	USERS,
} from "./helpers.ts";

interface BatchRow {
	id: string;
	status: string;
	source: string;
	workOrderCount: number;
}

test("flujo 1: plan masivo confirmado y lote deshecho sin borrar órdenes", async ({ page }) => {
	await login(page, USERS.coordinator);
	await page.goto("/programacion/planes/nuevo");
	await page.getByLabel("Nombre del plan").fill(`E2E plan ${Date.now()}`);
	const site = page.getByLabel("Sede");
	await site.selectOption({ index: 1 });
	await page.getByRole("radio", { name: "Habitaciones" }).check({ force: true });
	await page
		.getByRole("group", { name: /Servicios/ })
		.getByRole("checkbox")
		.first()
		.check({ force: true });
	await page.getByRole("button", { name: "Siguiente" }).click();
	await page.getByRole("button", { name: "Siguiente" }).click();
	await page.getByRole("button", { name: "Previsualizar" }).click();

	const confirm = page.getByRole("button", { name: /^Confirmar y crear [\d.]+ órdenes$/ });
	await expect(confirm).toBeEnabled({ timeout: 30_000 });
	await confirm.click();
	await expect(page.getByText(/^Se crearon [\d.]+ órdenes$/)).toBeVisible({ timeout: 60_000 });

	const before = await getJson<{ items: BatchRow[] }>(page, "/schedule-batches");
	const batch = before.items.find((b) => b.status === "active" && b.source === "plan");
	expect(batch?.workOrderCount ?? 0).toBeGreaterThan(0);

	await page.goto("/programacion/lotes");
	await page.getByRole("button", { name: "Deshacer lote" }).first().click();
	const dialog = page.getByRole("dialog", { name: "Deshacer lote" });
	await expect(dialog.getByText(/Lote deshecho/)).toBeVisible();
	await dialog.getByRole("button", { name: "Deshacer lote" }).click();
	await expect(dialog).toBeHidden();

	await expect
		.poll(async () => {
			const after = await getJson<{ items: BatchRow[] }>(page, "/schedule-batches");
			return after.items.find((b) => b.id === batch?.id)?.status;
		})
		.toBe("undone");
	// Las órdenes siguen existiendo: el lote conserva su conteo (ADR 0020).
	const after = await getJson<{ items: BatchRow[] }>(page, "/schedule-batches");
	expect(after.items.find((b) => b.id === batch?.id)?.workOrderCount).toBe(batch?.workOrderCount);
});

test("flujo 5: equipo no apto bloquea la entrega hasta la reverificación", async ({ page }) => {
	await login(page, USERS.biomedical);
	const { order, detail } = await pickOrder(page, "assigned", (d) => d.equipment.length > 0);
	const equipment = detail.equipment as { id: string }[];

	const execution = await page.request.post(`/api/v1/field/orders/${order.id}/execution`, {
		headers: { "idempotency-key": `e2e-exec-${order.id}-${Date.now()}` },
		data: {
			method: "code",
			capturedAt: new Date().toISOString(),
			equipment: equipment.map((e, i) => ({
				assetId: e.id,
				physicalState: "Bueno",
				functionalState: i === 0 ? "No funciona" : "Funciona",
				maintenanceReport: i === 0 ? "OT-E2E" : "",
			})),
		},
	});
	expect(execution.ok(), "ejecución").toBe(true);
	await postAtp(page, order.id, () => 12);
	await expect.poll(() => statusOf(page, order.id)).toBe("unfit");

	await page.goto(`/campo/orden/${order.id}`);
	await expect(page.getByText("Equipo fuera de servicio")).toBeVisible();
	const card = page.getByRole("region", { name: /^Equipo / }).first();
	await card.getByText("Bueno", { exact: true }).click();
	await card.getByText("Funciona", { exact: true }).click();
	await expectAccessible(page);
	await page.getByRole("button", { name: "Registrar reverificación" }).click();
	await expect.poll(() => statusOf(page, order.id), { timeout: 30_000 }).toBe("pending_handover");
});

test("flujo 7: exporta las lecturas ATP a Excel", async ({ page }) => {
	await login(page, USERS.coordinator);
	await page.goto("/informes");
	const [file] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: "Lecturas ATP en Excel" }).click(),
	]);
	expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
	const path = await file.path();
	const book = new ExcelJS.Workbook();
	await book.xlsx.readFile(path);
	const sheet = book.worksheets[0];
	expect(sheet?.rowCount ?? 0).toBeGreaterThan(1);
	const values = (sheet ? sheet.getRow(1).values : []) as unknown[];
	const header = values.filter(Boolean).map(String);
	expect(header).toContain("RLU");
});

test("tablero: indicador → órdenes → detalle de la orden", async ({ page }) => {
	await login(page, USERS.coordinator);
	await page.goto("/tablero");
	await expect(page.getByRole("heading", { name: "Indicadores del periodo" })).toBeVisible();
	await page.getByRole("link", { name: "Ver órdenes" }).first().click();
	await expect(page).toHaveURL(/\/tablero\/detalle\?/);
	await expectAccessible(page);
	const first = page.getByRole("link", { name: /^[A-Z]+-[\w-]+$/ }).first();
	await expect(first).toBeVisible();
	const code = (await first.textContent())?.trim() ?? "";
	await first.click();
	await expect(page.getByRole("heading", { name: `Orden ${code}` })).toBeVisible();
	await expectAccessible(page);
});
