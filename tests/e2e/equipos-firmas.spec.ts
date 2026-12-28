import { expect, type Page, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { expectAccessible, login, pendingOf, USERS } from "./helpers.ts";

/**
 * Equipos por área y firmas de biomédicos (ADR 0048): se cargan del mismo Excel, y la ronda
 * empieza con los equipos del área y admite otra unidad de cualquiera.
 */

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Dibuja una firma inventada sobre papel, como un escaneo. */
const scannedSignature = (page: Page) =>
	page.evaluate(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 480;
		canvas.height = 180;
		const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
		ctx.fillStyle = "#f4f1ea";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.strokeStyle = "#1b2a6b";
		ctx.lineWidth = 5;
		ctx.beginPath();
		ctx.moveTo(40, 110);
		for (let x = 40; x < 430; x += 6) ctx.lineTo(x, 95 + 45 * Math.sin(x / 22));
		ctx.stroke();
		return canvas.toDataURL("image/png").split(",")[1] ?? "";
	});

async function workbook(page: Page) {
	const book = new ExcelJS.Workbook();
	const areas = book.addWorksheet("Areas");
	areas.addRows([
		["Area", "Equipo"],
		["Sala de ejemplo", "Lámpara de examen"],
		[null, "Aspirador"],
	]);
	const signatures = book.addWorksheet("Firmas");
	signatures.addRows([
		["Nombre del responsable", "Firma"],
		["Camila de Ejemplo", null],
		["Sin Firma de Ejemplo", null],
	]);
	const image = book.addImage({ base64: await scannedSignature(page), extension: "png" });
	signatures.addImage(image, { tl: { col: 1, row: 1 }, ext: { width: 160, height: 60 } });
	return {
		name: "equipos y firmas.xlsx",
		mimeType: XLSX,
		buffer: Buffer.from(await book.xlsx.writeBuffer()),
	};
}

test("el Administrador carga los equipos por área y las firmas del mismo Excel", async ({
	page,
}) => {
	await login(page, USERS.admin);
	const file = await workbook(page);

	await page.goto("/catalogo/equipos");
	await page.getByLabel("Importar de Excel").setInputFiles(file);
	await expect(page.getByRole("heading", { name: "Revisa antes de importar" })).toBeVisible();
	await expectAccessible(page);
	await page.getByRole("button", { name: "Importar 1 grupo" }).click();
	await expect(page.getByText("Equipos importados")).toBeVisible();
	await page.getByRole("button", { name: "Editar Sala de ejemplo" }).click();
	await expect(page.getByLabel("Equipos", { exact: true })).toHaveValue(
		"Lámpara de examen\nAspirador",
	);
	await expectAccessible(page);

	await page.goto("/admin/configuracion");
	await page.getByText("Firmas", { exact: true }).click();
	await page.getByLabel("Importar de Excel").setInputFiles(file);
	await expect(page.getByText(/^Sin Firma de Ejemplo\./)).toBeVisible();
	await expect(page.getByRole("img", { name: "Firma de Camila de Ejemplo" })).toBeVisible();
	await expectAccessible(page);
	await page.getByRole("button", { name: "Importar 1 firma" }).click();
	await expect(page.getByText("Firmas importadas")).toBeVisible();

	await page.getByRole("button", { name: "Editar Camila de Ejemplo" }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel(/^Cargo/).fill("Ingeniera biomédica");
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Guardar" }).click();
	await expect(page.getByText("Ingeniera biomédica", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Archivar Camila de Ejemplo" }).click();
	await expect(page.getByRole("img", { name: "Firma de Camila de Ejemplo" })).toHaveCount(0);
});

test("la ronda trae los equipos del área y se agrega otra unidad", async ({ page }) => {
	await login(page, USERS.biomedical);
	// En la semilla, las habitaciones individuales tienen equipos asociados.
	const room = (await pendingOf(page, "room")).find((o) =>
		o.assetName.startsWith("Habitación individual"),
	);
	if (!room) throw new Error("No hay habitaciones individuales pendientes.");
	const base = "Toma de oxígeno";
	await page.goto(`/ronda/${room.id}`);
	const surfaces = page.getByRole("region", { name: "Medición luminometría" });
	const unit = surfaces.getByRole("textbox", { name: "Superficie", exact: true });
	const values = () => unit.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
	await expect.poll(values).toContain(base);
	await page.getByRole("button", { name: `Agregar otro: ${base}` }).click();
	await expect.poll(values).toContain(`${base} 2`);
	await expectAccessible(page);
	await page
		.getByRole("region", { name: "Equipos revisados" })
		.getByRole("button", { name: `Quitar ${base} 2`, exact: true })
		.click();
	await expect.poll(values).not.toContain(`${base} 2`);
	await page.getByLabel("Equipo por agregar").selectOption({ label: `${base} · de esta área` });
	await page.getByRole("button", { name: "Agregar equipo" }).click();
	await expect.poll(values).toContain(`${base} 2`);
});
