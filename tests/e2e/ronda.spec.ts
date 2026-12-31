import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import {
	expectAccessible,
	getJson,
	login,
	orders,
	pendingOf,
	pickPending,
	statusOf,
	USERS,
} from "./helpers.ts";

/** Firma registrada en la semilla. */
const BIOMEDIC = "Biomédico de Ejemplo";
/** La única de la semilla autorizada para firmar en «Revisado por». */
const REVIEWER = "Biomédica de Ejemplo";

/**
 * Flujo completo (ADR 0028, 0029 y 0046): abrir el ciclo, marcar en Seguimiento
 * Biomédica, llenar la ronda con luminometría, firmar los tres y ver el informe.
 */

interface Progress {
	today: string;
	cycles: { id: string; endsOn: string; pending: number }[];
	cycle: { id: string; endsOn: string; total: number; done: number };
}

test("programación: cierra el ciclo, abre el siguiente con todas las áreas y lo anula", async ({
	page,
}) => {
	await login(page, USERS.coordinator);
	const [site] = await getJson<{ id: string }[]>(page, "/catalog/sites");
	const progress = () => getJson<Progress>(page, `/cycles/progress?siteId=${site?.id}`);
	const before = await progress();
	await page.goto("/programacion");
	await expect(page.getByRole("heading", { level: 2, name: /^Ciclo del/ })).toBeVisible();

	// Cerrar antes deja lo que falta vencido y habilita el ciclo siguiente.
	const dialog = page.getByRole("dialog");
	const yesterday = new Date(Date.parse(before.today) - 86_400_000).toISOString().slice(0, 10);
	await page.getByRole("button", { name: "Cambiar fecha de cierre" }).click();
	await dialog.getByLabel("Cierra").fill(yesterday);
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Guardar fecha" }).click();
	await expect(page.getByText(/^El ciclo cerró y faltan? .* por realizar/)).toBeVisible();

	await page.getByRole("button", { name: "Abrir ciclo siguiente" }).click();
	await expect(dialog.getByText(/del ciclo anterior quedaron sin realizar/)).toBeVisible();
	await expect(dialog.getByText(/^Son 45 días/)).toBeVisible();
	await expectAccessible(page);
	const [response] = await Promise.all([
		page.waitForResponse((r) => r.url().endsWith("/api/v1/cycles")),
		dialog.getByRole("button", { name: "Abrir ciclo" }).click(),
	]);
	expect(response.status()).toBe(201);
	const opened = (await response.json()) as { id: string; areas: number; carriedOver: number };
	expect(opened.carriedOver).toBeGreaterThanOrEqual(before.cycles[0]?.pending ?? 0);
	await expect(page.getByText(/^Ciclo abierto con [\d.]+ áreas/)).toBeVisible();
	await expect(
		page.getByRole("img", { name: new RegExp(`^0 de ${opened.areas} áreas realizadas`) }),
	).toBeVisible();

	// Anularlo no borra nada y devuelve lo pendiente al ciclo anterior (ADR 0020 y 0047).
	await page.getByRole("button", { name: "Anular ciclo" }).click();
	await dialog.getByLabel("Motivo").fill("Se abrió por error");
	await expectAccessible(page);
	const [undo] = await Promise.all([
		page.waitForResponse((r) => r.url().endsWith("/undo")),
		dialog.getByRole("button", { name: "Anular ciclo" }).click(),
	]);
	expect(((await undo.json()) as { cancelled: number }).cancelled).toBe(opened.areas);
	await expect(page.getByText(/^Se anuló el ciclo del/)).toBeVisible();
	await page.goto("/programacion/lotes");
	await expect(page.getByText(/Se abrió por error/).filter({ visible: true })).toBeVisible();
	const restored = await page.request.patch(`/api/v1/cycles/${before.cycle.id}`, {
		data: { endsOn: before.cycle.endsOn },
	});
	expect(restored.ok()).toBe(true);
	expect((await progress()).cycle).toEqual(before.cycle);
});

test("seguimiento: se busca un área, se marca realizada y se deshace", async ({ page }) => {
	await login(page, USERS.biomedical);
	const area = (await orders(page, "statuses=scheduled&round=none&sort=visit")).findLast(
		(o) => o.cycleId,
	);
	if (!area) throw new Error("No hay áreas pendientes en el ciclo.");
	await page.goto("/seguimiento");
	await expect(page.getByRole("heading", { level: 2, name: /^Áreas del ciclo/ })).toBeVisible();
	await page.getByLabel("Buscar área").fill(area.assetCode);
	const row = page.getByRole("listitem").filter({ hasText: area.assetCode }).first();
	await row.getByText("Realizada", { exact: true }).click();
	await expect(page.getByText(`${area.assetCode} quedó realizada hoy`)).toBeVisible();
	await expect.poll(() => statusOf(page, area.id)).toBe("done");
	await page.getByRole("button", { name: "Deshacer" }).click();
	await expect.poll(() => statusOf(page, area.id)).toBe("scheduled");
});

test("seguimiento sin señal: lo marcado queda en cola y se envía al volver", async ({
	page,
	context,
}) => {
	await login(page, USERS.biomedical);
	const room = await pickPending(page, "room");
	await page.goto("/seguimiento");
	const row = page.getByRole("listitem").filter({ hasText: room.assetCode }).first();
	await expect(row).toBeVisible();
	await context.setOffline(true);
	await row.getByText("Realizada", { exact: true }).click();
	await expect(page.getByText("Se enviará al volver la señal.")).toBeVisible();
	await context.setOffline(false);
	await expect.poll(() => statusOf(page, room.id), { timeout: 30_000 }).toBe("done");
});

/** Quien entrega y quien revisa eligen su nombre; quien recibe firma a mano (ADR 0048). */
async function sign(page: Page, role: string) {
	const dialog = page.getByRole("dialog");
	if (role === "recibido por") {
		await dialog.getByLabel("Nombre completo").fill("Persona de Ejemplo");
		await drawSignature(page);
		await dialog.getByRole("checkbox").check();
	} else if (role === "revisado por") {
		const names = dialog.getByLabel("Nombre de quien revisa");
		await expect(names.getByRole("option")).toHaveText(["Elige el nombre", REVIEWER]);
		await names.selectOption({ label: REVIEWER });
		await expect(dialog.getByRole("img", { name: `Firma de ${REVIEWER}` })).toBeVisible();
	} else {
		await dialog.getByLabel("Nombre del biomédico").selectOption({ label: BIOMEDIC });
		await expect(dialog.getByRole("img", { name: `Firma de ${BIOMEDIC}` })).toBeVisible();
	}
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Firmar" }).click();
	await expect(dialog).toBeHidden();
}

async function drawSignature(page: Page) {
	const pad = page.locator("dialog[open] canvas").first();
	await pad.scrollIntoViewIfNeeded();
	const box = await pad.boundingBox();
	if (!box) throw new Error("Sin recuadro de firma.");
	await page.mouse.move(box.x + 40, box.y + 60);
	await page.mouse.down();
	for (let i = 0; i < 8; i++)
		await page.mouse.move(box.x + 40 + i * 20, box.y + 60 + (i % 2 ? -20 : 20));
	await page.mouse.up();
}

test("informe: lo marcado como realizado entra solo y desde ahí se registra la luminometría", async ({
	page,
}) => {
	await login(page, USERS.biomedical);
	const equipment = await pickPending(page, "equipment");
	const done = await page.request.post(`/api/v1/work-orders/${equipment.id}/done`, { data: {} });
	expect(done.ok()).toBe(true);
	await page.goto("/ronda/informe?view=missing");
	await expectAccessible(page);
	const link = page.getByRole("link", { name: `Registrar luminometría de ${equipment.assetCode}` });
	await link.click();
	await expect(page.getByRole("region", { name: "Medición luminometría" })).toBeInViewport();
	await page.getByLabel("Valor medido").first().fill("40");
	await page
		.getByRole("group", { name: "Resultado", exact: true })
		.first()
		.getByText("Cumple", { exact: true })
		.click();
	await page.getByRole("button", { name: "Guardar cambios" }).click();
	await expect(page.getByText("Ronda guardada", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Volver al informe" }).click();
	await expect(page).toHaveURL(/view=missing/);
	await expect(link).toHaveCount(0);
});

test("ronda: se llena con luminometría, la firman los tres y sale el informe", async ({ page }) => {
	test.setTimeout(120_000);
	await login(page, USERS.biomedical);
	const room = await pickPending(page, "room");
	// Solo se puede agregar un equipo realizado el mismo día (ADR 0035).
	const [equipment] = await pendingOf(page, "equipment", `&siteId=${room.siteId}`);
	if (!equipment) throw new Error("No hay equipos pendientes en la sede.");
	await page.goto(`/ronda/${room.id}`);
	const picker = page.getByLabel("Equipo por agregar");
	const option = picker.getByRole("option", { name: new RegExp(`^${equipment.assetCode} `) });
	await expect(page.getByRole("region", { name: "Equipos revisados" })).toBeVisible();
	await expect(option).toHaveCount(0);
	await page.request.post(`/api/v1/work-orders/${equipment.id}/done`, { data: {} });
	await page.reload();
	await expect(option).toBeAttached();
	await picker.selectOption((await option.getAttribute("value")) ?? "");
	await page.getByRole("button", { name: "Agregar equipo" }).click();
	const added = page.getByLabel("Nombre del equipo").last();
	await expect(added).toHaveValue(equipment.assetName);
	await expect(added).not.toBeEditable();
	await expect(option).toHaveCount(0);
	// La ubicación y el SN / Activo empiezan en blanco para escribirlos; no son obligatorios.
	await expect(page.getByLabel("Ubicación específica")).toHaveValue("");
	await expect(page.getByLabel("SN / Activo").last()).toHaveValue("");
	await page.getByLabel("Ubicación específica").fill("Cama 2, costado norte");
	await page.getByLabel("SN / Activo").last().fill("SN-7788");
	await page.getByLabel("Hora de inicio").fill("00:01");
	for (const group of await page.getByRole("group", { name: /Estado (físico|funcional)/ }).all())
		await group.getByText("OK", { exact: true }).click();
	const values = page.getByLabel("Valor medido");
	await values.nth(0).fill("120");
	await values.nth(1).fill("480");
	const results = page.getByRole("group", { name: "Resultado", exact: true });
	await results.nth(0).getByText("Cumple", { exact: true }).click();
	await results.nth(1).getByText("No cumple", { exact: true }).click();
	// Lo que no cumple se limpia de nuevo y se mide otra vez.
	await page.getByLabel("Nuevo valor").fill("90");
	await page
		.getByRole("group", { name: "Resultado de la segunda" })
		.getByText("No cumple", { exact: true })
		.click();
	// Si la segunda tampoco cumple, se permite una tercera.
	await page.getByLabel("Tercer valor").fill("30");
	await page
		.getByRole("group", { name: "Resultado de la tercera" })
		.getByText("Cumple", { exact: true })
		.click();
	await page
		.getByRole("group", { name: /batería/ })
		.getByText("Sí", { exact: true })
		.click();
	await page.getByLabel("Hora final").fill("00:02");
	await expectAccessible(page);
	await page
		.getByRole("button", { name: /Guardar/ })
		.first()
		.click();

	for (const role of ["entregado por", "recibido por", "revisado por"]) {
		await page.getByRole("button", { name: `Firmar: ${role}` }).click();
		await sign(page, role);
	}
	await expect.poll(() => statusOf(page, room.id)).toBe("closed");
	const [signed] = await orders(page, `q=${room.code}`);
	expect(signed).toMatchObject({ round: "signed", signatures: 3 });
	await page.getByRole("link", { name: "Ver hoja del día" }).first().click();
	await expect(
		page
			.getByRole("region", { name: /^Hoja de / })
			.getByRole("img", { name: /(Persona|Biomédic[oa]) de Ejemplo/ }),
	).toHaveCount(3);
	const sheet = page.getByRole("region", { name: /^Hoja de / });
	for (const text of ["480 → 90 → 30 RLU", "Cama 2, costado norte", "SN-7788"])
		await expect(sheet.getByText(text)).toBeVisible();
	await expectAccessible(page);
});

test("informe por área: el área y sus equipos del día van en una hoja y se firman una vez", async ({
	page,
}) => {
	await login(page, USERS.biomedical);
	// Una sede con dos equipos y una habitación pendientes; no toda sede los tiene en la semilla.
	const equipment = await pendingOf(page, "equipment");
	const inside = equipment.find((e) => equipment.filter((o) => o.siteId === e.siteId).length > 1);
	const other = equipment.find((e) => e.siteId === inside?.siteId && e.id !== inside.id);
	if (!inside || !other) throw new Error("Faltan equipos pendientes en una misma sede.");
	const [room] = await pendingOf(page, "room", `&siteId=${inside.siteId}`);
	if (!room) throw new Error("Falta una habitación pendiente en la sede.");
	// Uno de los equipos está en la habitación; el otro se realiza el mismo día en otra parte.
	const moved = await page.request.patch(`/api/v1/catalog/assets/${inside.assetId}`, {
		data: { roomId: room.assetId },
	});
	expect(moved.ok()).toBe(true);
	const pair = [room, inside];
	// Un día sin más visitas, para que el informe tenga solo estas.
	let day = "";
	for (let i = 1; i <= 28 && !day; i++) {
		const candidate = `2026-01-${String(i).padStart(2, "0")}`;
		const report = await getJson<{ items: unknown[] }>(
			page,
			`/rounds/report?from=${candidate}&to=${candidate}`,
		);
		if (report.items.length === 0) day = candidate;
	}
	for (const o of [...pair, other]) {
		await page.request.post(`/api/v1/work-orders/${o.id}/done`, { data: { doneOn: day } });
		const saved = await page.request.post(`/api/v1/rounds/${o.id}`, {
			data: {
				roundDate: day,
				startTime: "08:00",
				endTime: "09:00",
				specificLocation: o.assetCode,
				equipment: [{ name: "Monitor", physicalState: "ok", functionalState: "ok" }],
				readings: [{ surface: "Pantalla", rlu: 40, meets: true }],
				batteryConnected: true,
				capturedAt: new Date().toISOString(),
			},
		});
		expect(saved.ok()).toBe(true);
	}
	await page.goto(`/ronda/informe?from=${day}&to=${day}`);
	await expect(page.getByText("3 visitas realizadas en 2 hojas")).toBeVisible();
	await page.getByRole("link", { name: `Ver hoja y firmar de ${room.assetCode}` }).click();
	const sheet = page.getByRole("region", { name: /^Hoja de / });
	await expect(sheet).toHaveCount(1);
	for (const o of pair) await expect(sheet.getByText(o.assetCode).first()).toBeAttached();
	await expectAccessible(page);

	for (const role of ["entregado por", "recibido por"]) {
		await page.getByRole("button", { name: `Firmar la hoja: ${role}` }).click();
		await sign(page, role);
	}
	for (const o of pair) await expect.poll(() => statusOf(page, o.id)).toBe("closed");
	expect(await statusOf(page, other.id)).toBe("done");
	await expect(sheet.getByRole("img", { name: /(Persona|Biomédic[oa]) de Ejemplo/ })).toHaveCount(
		2,
	);
});

test("ronda desde la lista: se llena ahí mismo y se firma una vez por área", async ({ page }) => {
	await login(page, USERS.biomedical);
	const room = await pickPending(page, "room");
	await page.goto("/ronda");
	await page.getByLabel("Buscar área").fill(room.assetCode);
	const row = page.getByRole("listitem").filter({ hasText: room.assetCode }).first();
	await row.getByRole("button", { name: `Llenar aquí ${room.assetCode}` }).click();
	const form = page.getByRole("form", { name: `Llenar la ronda de ${room.assetCode}` });
	await expect(form.getByRole("region", { name: "Medición luminometría" })).toBeVisible();
	for (const group of await form.getByRole("group", { name: /Estado (físico|funcional)/ }).all())
		await group.getByText("OK", { exact: true }).click();
	if ((await form.getByLabel("Valor medido").count()) === 0) {
		await form.getByRole("button", { name: "Agregar superficie" }).click();
		await form.getByLabel("Superficie", { exact: true }).fill("Baranda");
	}
	await form.getByLabel("Valor medido").first().fill("40");
	await form
		.getByRole("group", { name: "Resultado", exact: true })
		.first()
		.getByText("Cumple", { exact: true })
		.click();
	await form
		.getByRole("group", { name: /batería/ })
		.getByText("Sí", { exact: true })
		.click();
	await expectAccessible(page);
	await form.getByRole("button", { name: "Guardar como realizada" }).click();
	await expect(page.getByText(`${room.assetCode}: ronda guardada`)).toBeVisible();
	await expect.poll(() => statusOf(page, room.id)).toBe("done");

	// La misma ronda queda por firmar, y se firma desde el informe por área.
	await page.getByRole("button", { name: "Ver las que faltan por firmar" }).click();
	await page.getByRole("link", { name: "Firmar por área" }).click();
	const signatures = page.getByRole("region", {
		name: new RegExp(`^Firmas de ${room.assetCode} `),
	});
	await expectAccessible(page);
	for (const role of ["entregado por", "recibido por"]) {
		await signatures.getByRole("button", { name: `Firmar la hoja: ${role}` }).click();
		await sign(page, role);
	}
	await expect.poll(() => statusOf(page, room.id)).toBe("closed");

	// Con dos firmas queda en «Por revisar»; pasa a «Firmadas» con la de quien revisa.
	const tab = async (name: string) => {
		await page.goto("/ronda");
		await page.getByRole("radio", { name }).check({ force: true });
		await page.getByLabel("Buscar área").fill(room.assetCode);
	};
	const visit = page.locator(`a[href="/ronda/${room.id}"]`);
	expect((await orders(page, `q=${room.code}`))[0]).toMatchObject({ round: "review" });
	await tab("Por revisar");
	await expect(visit).toBeVisible();
	await expectAccessible(page);
	await page.getByRole("link", { name: "Revisar por área" }).click();
	// La semilla puede traer la misma área por revisar en otra fecha: la de hoy es la última.
	await expect(signatures.last()).toBeVisible();
	const before = await signatures.count();
	await signatures.last().getByRole("button", { name: "Firmar la hoja: revisado por" }).click();
	await sign(page, "revisado por");
	await expect.poll(async () => (await orders(page, `q=${room.code}`))[0]?.round).toBe("signed");
	await expect(signatures).toHaveCount(before - 1);
	await tab("Firmadas");
	await expect(visit).toBeVisible();

	// El informe se descarga en PDF, con el pie institucional en la hoja.
	await page.goto(`/ronda/informe?ids=${room.id}`);
	const sheet = page.locator(".round-preview .round-sheet");
	await expect(sheet.getByRole("img", { name: "Vigilado Supersalud" })).toBeVisible();
	await expect(sheet.getByText("COPIA CONTROLADA")).toBeVisible();
	await expect(sheet).not.toContainText("GRUPO ELITE");
	const waiting = page.waitForEvent("download");
	await page.getByRole("button", { name: "Descargar PDF" }).click();
	const file = await waiting;
	expect(file.suggestedFilename()).toMatch(/^ronda_.+\.pdf$/);
	expect((await readFile(await file.path())).subarray(0, 5).toString()).toBe("%PDF-");
});

test("filtro de sede: está en todas las pestañas y separa las visitas", async ({ page }) => {
	await login(page, USERS.admin);
	for (const path of [
		"/dashboard",
		"/programacion",
		"/programacion/inventario",
		"/programacion/lotes",
		"/programacion/exportar",
		"/seguimiento",
		"/ronda/informe",
		"/informes",
		"/catalogo/estructura",
		"/catalogo/activos",
	]) {
		await page.goto(path);
		await expect(page.getByRole("combobox", { name: "Sede", exact: true }), path).toBeVisible();
	}
	await page.goto("/ordenes");
	await page.getByRole("button", { name: /^Filtros/ }).click();
	await expect(page.getByLabel("Sede", { exact: true })).toBeVisible();

	await page.goto("/ronda");
	const site = page.getByLabel("Sede", { exact: true });
	const total = async (label: string) => {
		const answer = page.waitForResponse(
			(r) => r.url().includes("/work-orders?") && r.url().includes("siteId="),
		);
		await site.selectOption({ label });
		return ((await (await answer).json()) as { total: number }).total;
	};
	const all = await page.request.get("/api/v1/work-orders?round=none&statuses=scheduled,done");
	const everything = ((await all.json()) as { total: number }).total;
	const kennedy = await total("Sede Kennedy");
	const santaAna = await total("Sede Santa Ana");
	expect(kennedy).toBeGreaterThan(0);
	expect(kennedy + santaAna).toBe(everything);
});
