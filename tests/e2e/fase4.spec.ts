import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { expectAccessible, login, USERS } from "./helpers.ts";

test("flujo 7: exporta la luminometría a Excel", async ({ page }) => {
	await login(page, USERS.coordinator);
	await page.goto("/informes");
	const [file] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: "Luminometría en Excel" }).click(),
	]);
	expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
	const path = await file.path();
	const book = new ExcelJS.Workbook();
	await book.xlsx.readFile(path);
	const sheet = book.worksheets[0];
	expect(sheet?.rowCount ?? 0).toBeGreaterThan(1);
	const values = (sheet ? sheet.getRow(1).values : []) as unknown[];
	const header = values.filter(Boolean).map(String);
	expect(header).toContain("Valor medido (RLU)");
});

test("tablero: indicador → órdenes → detalle de la orden", async ({ page }) => {
	await login(page, USERS.coordinator);
	await page.goto("/tablero");
	await expect(page.getByRole("heading", { name: /^Indicadores/ })).toBeVisible();
	await page.getByRole("link", { name: "Ver órdenes" }).first().click();
	await expect(page).toHaveURL(/\/tablero\/detalle\?/);
	await expectAccessible(page);
	const first = page.getByRole("link", { name: /^[A-Z]+-[\w-]+$/ }).first();
	await expect(first).toBeVisible();
	const code = (await first.textContent())?.trim() ?? "";
	await first.click();
	await expect(page.getByText(`Orden ${code}`)).toBeVisible();
	await expectAccessible(page);
});
