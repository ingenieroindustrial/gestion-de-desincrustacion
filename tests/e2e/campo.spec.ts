import { expect, test } from "@playwright/test";
import {
	expectAccessible,
	login,
	measureInUi,
	pickOrder,
	postAtp,
	postReworkDone,
	statusOf,
	USERS,
} from "./helpers.ts";

test("flujo 2: registra la ejecución sin señal y la sincroniza al volver la conexión", async ({
	page,
	context,
}) => {
	await login(page, USERS.biomedical);
	const { order } = await pickOrder(page, "assigned", (d) => d.equipment.length === 0);

	await page.goto(`/campo/orden/${order.id}`);
	await expect(page.getByRole("button", { name: "Registrar ejecución" })).toBeVisible();
	await context.setOffline(true);
	await page.getByRole("checkbox", { name: /confirmo que estoy en/ }).check();
	await page.getByRole("button", { name: "Registrar ejecución" }).click();
	await expect(page.getByText(/Sin conexión · 1 registro guardado en el teléfono/)).toBeVisible();

	await context.setOffline(false);
	// Al volver la señal la cola se envía sola y la orden pasa a luminometría.
	await expect.poll(() => statusOf(page, order.id), { timeout: 30_000 }).toBe("pending_atp");
	await expect(page.getByRole("button", { name: /Comenzar lecturas/ })).toBeVisible();
	await expect(page.getByText(/registro.* por enviar|Sin conexión/)).toHaveCount(0);
});

test("flujo 3: lectura no conforme, relimpieza y nueva medición conforme", async ({ page }) => {
	await login(page, USERS.biomedical);
	const { order } = await pickOrder(
		page,
		"pending_atp",
		(d) => d.order.reworkCount === 0 && d.checkpoints.length > 1,
	);

	await page.goto(`/campo/orden/${order.id}`);
	// El primer punto queda muy por encima de cualquier banda de ejemplo.
	await measureInUi(page, (i) => (i === 0 ? 99_999 : 12));
	await expect(page.getByText("Puntos no conformes")).toBeVisible();
	await expect.poll(() => statusOf(page, order.id)).toBe("rework");

	await page.goto(`/campo/orden/${order.id}`);
	await page.getByRole("button", { name: "Registrar relimpieza y medir" }).click();
	// Solo se miden de nuevo los puntos no conformes.
	const measured = await measureInUi(page, () => 15);
	expect(measured).toBe(1);
	await expect(page.getByText("Todas las lecturas son conformes")).toBeVisible();
	await expect.poll(() => statusOf(page, order.id)).toBe("pending_handover");
});

test("flujo 4: escalamiento por reprocesos agotados y aceptación de Coordinación", async ({
	page,
	browser,
}) => {
	await login(page, USERS.biomedical);
	const { order } = await pickOrder(
		page,
		"pending_atp",
		(d) => d.order.reworkCount === 0 && d.equipment.length === 0,
	);
	// Preparación por API: tres mediciones no conformes agotan los dos reprocesos de ejemplo.
	for (let round = 0; round < 3; round++) {
		await postAtp(page, order.id, () => 99_999);
		if (round < 2) {
			expect(await statusOf(page, order.id)).toBe("rework");
			await postReworkDone(page, order.id);
		}
	}
	expect(await statusOf(page, order.id)).toBe("escalated");

	const desk = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await login(desk, USERS.coordinator);
	await desk.goto("/seguimiento?vista=escaladas");
	const row = desk.getByRole("listitem").filter({ hasText: order.code });
	await expect(row).toBeVisible();
	await expectAccessible(desk);
	await row.getByRole("button", { name: "Aceptar no conformidad" }).click();
	await desk
		.getByRole("dialog")
		.getByLabel("Justificación")
		.fill("Necesidad clínica de la cama; se repite la desincrustación la próxima semana.");
	await desk.getByRole("dialog").getByRole("button", { name: "Aceptar no conformidad" }).click();
	await expect(row).toBeHidden();
	await expect.poll(() => statusOf(page, order.id)).toBe("pending_handover");
	await desk.close();
});
