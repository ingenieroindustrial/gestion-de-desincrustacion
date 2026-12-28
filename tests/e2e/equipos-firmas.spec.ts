import { expect, type Page, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { expectAccessible, getJson, login, pendingOf, USERS } from "./helpers.ts";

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

test("una ronda abierta o guardada antes de asociar los equipos los trae después", async ({
	page,
}) => {
	await login(page, USERS.admin);
	const room = (await pendingOf(page, "room")).find((o) =>
		o.assetName.startsWith("Habitación individual"),
	);
	if (!room) throw new Error("No hay habitaciones individuales pendientes.");
	const url = `/api/v1/catalog/assets/${room.assetId}`;
	const groups = await getJson<{ id: string; equipment: string[] }[]>(
		page,
		"/catalog/equipment-groups",
	);
	const group = groups.find((g) => g.equipment.includes("Toma de oxígeno"));
	const assign = async (equipmentGroupId: string | null) =>
		expect((await page.request.patch(url, { data: { equipmentGroupId } })).ok()).toBe(true);
	await assign(null);
	const saved = await page.request.post(`/api/v1/rounds/${room.id}`, {
		data: {
			roundDate: "2026-01-02",
			startTime: "08:00",
			endTime: "09:00",
			specificLocation: room.assetCode,
			equipment: [],
			readings: [],
			batteryConnected: null,
			capturedAt: new Date().toISOString(),
		},
	});
	expect(saved.ok()).toBe(true);
	await page.goto(`/ronda/${room.id}`);
	const readings = page.getByRole("region", { name: "Medición luminometría" });
	await expect(readings.getByText("Esta área no tiene equipos asociados")).toBeVisible();
	await expect(readings.getByRole("link", { name: "Catálogo › Áreas" })).toBeVisible();
	await expectAccessible(page);
	await assign(group?.id ?? null);
	await page.reload();
	await expect(readings.getByLabel("Quitar Toma de oxígeno")).toBeVisible();
	await expect(readings.getByText("Esta área no tiene equipos asociados")).toHaveCount(0);
	// Lo que se sumó no está guardado: primero se guarda y después se firma.
	await expect(page.getByRole("button", { name: "Firmar: entregado por" })).toBeDisabled();
});

test("la ronda dice qué campos faltan, los marca y lleva a cada uno", async ({ page }) => {
	await login(page, USERS.biomedical);
	const room = (await pendingOf(page, "room")).find((o) =>
		o.assetName.startsWith("Habitación individual"),
	);
	if (!room) throw new Error("No hay habitaciones individuales pendientes.");
	await page.goto(`/ronda/${room.id}`);
	const equipment = page.getByRole("region", { name: "Equipos revisados" });
	const readings = page.getByRole("region", { name: "Medición luminometría" });
	await expect(equipment).toBeVisible();
	await expect(page.getByText("Falta llenar.")).toHaveCount(0);

	// Un valor sin resultado no deja guardar: se nombra la superficie y se llega a ella.
	await readings.getByLabel("Observaciones").first().waitFor({ state: "detached" });
	const surface = await readings.getByLabel("Superficie", { exact: true }).first().inputValue();
	await readings.getByLabel("Valor medido").first().fill("80");
	await readings.getByLabel("Observaciones").first().fill("Se repite");
	await readings.getByLabel("Valor medido").first().fill("");
	await page.getByRole("button", { name: "Guardar como realizada" }).click();
	const wrong = page.getByRole("list", { name: "Campos por corregir" });
	await expect(wrong.getByRole("button").first()).toContainText(surface);
	await wrong.getByRole("button").first().click();
	await expect(readings.getByLabel("Valor medido").first()).toBeFocused();
	await expectAccessible(page);
	await readings.getByLabel("Valor medido").first().fill("30");
	await page.getByRole("button", { name: "Guardar como realizada" }).click();
	await expect(page.getByText("Ronda guardada", { exact: true })).toBeVisible();

	// Guardada pero incompleta: no se puede firmar y dice por qué.
	await expect(page.getByText(/^Todavía no se puede firmar: faltan \d+ campos/)).toBeVisible();
	await expect(page.getByRole("button", { name: "Firmar: entregado por" })).toBeDisabled();
	await expect(equipment.getByText("Falta llenar.").first()).toBeVisible();
	await expectAccessible(page);
	const missing = page.getByRole("list", { name: "Campos que faltan para firmar", exact: true });
	const battery = page.getByRole("group", { name: /batería/ });
	const toBattery = missing.getByRole("button", { name: /batería/ });
	await toBattery.click();
	await expect(battery.getByRole("radio").first()).toBeFocused();
	await battery.getByText("Sí", { exact: true }).click();
	await expect(toBattery).toHaveCount(0);
	for (const group of await equipment
		.getByRole("group", { name: /Estado (físico|funcional)/ })
		.all())
		await group.getByText("OK", { exact: true }).click();
	await expect(page.getByText("Para firmar, guarda los cambios.")).toBeVisible();
	await page.getByRole("button", { name: "Guardar cambios" }).click();
	await expect(page.getByRole("button", { name: "Firmar: entregado por" })).toBeEnabled();
});
