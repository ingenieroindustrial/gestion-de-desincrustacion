import { describe, expect, it } from "vite-plus/test";
import {
	ALLOWED_EVENTS,
	transition,
	type WorkOrderEvent,
} from "../../../src/shared/work-order/state-machine.ts";
import {
	BATCH_UNDONE,
	cancelReasonLabel,
	CARRIED_OVER,
	isPending,
	TERMINAL_STATUSES,
	WORK_ORDER_STATUSES,
	WORK_ORDER_STATUS_LABELS,
	type WorkOrderStatus,
} from "../../../src/shared/work-order/states.ts";

/** Un evento válido de cada tipo, para recorrer todas las combinaciones. */
const EVENTS: WorkOrderEvent[] = [
	{ type: "mark_done" },
	{ type: "mark_pending", signatures: 0 },
	{ type: "close", delivered: true, received: true },
	{ type: "cancel", reason: "Servicio cerrado por obra" },
];

const VALID: [WorkOrderStatus, WorkOrderEvent["type"], WorkOrderStatus][] = [
	["scheduled", "mark_done", "done"],
	["scheduled", "cancel", "cancelled"],
	["done", "mark_pending", "scheduled"],
	["done", "close", "closed"],
];

describe("máquina de estados de la OD (ADR 0028)", () => {
	for (const from of WORK_ORDER_STATUSES)
		for (const event of EVENTS) {
			const to = VALID.find(([f, e]) => f === from && e === event.type)?.[2];
			it(`${from} + ${event.type} → ${to ?? "rechazo"}`, () => {
				const result = transition(from, event);
				expect(result.ok).toBe(to !== undefined);
				if (result.ok) expect(result.to).toBe(to);
				else expect(result.message.length).toBeGreaterThan(0);
				expect(ALLOWED_EVENTS[from].includes(event.type)).toBe(to !== undefined);
			});
		}

	it("no devuelve a pendiente una orden con la ronda firmada", () => {
		expect(transition("done", { type: "mark_pending", signatures: 1 })).toMatchObject({
			ok: false,
			code: "round_signed",
		});
	});

	it("solo cierra con las firmas de quien entrega y de quien recibe", () => {
		for (const [delivered, received] of [
			[true, false],
			[false, true],
			[false, false],
		] as const)
			expect(transition("done", { type: "close", delivered, received })).toMatchObject({
				ok: false,
				code: "signatures_missing",
			});
	});

	it("exige motivo para cancelar", () => {
		expect(transition("scheduled", { type: "cancel", reason: "  " })).toMatchObject({
			ok: false,
			code: "reason_required",
		});
	});
});

describe("estados", () => {
	it("tienen etiqueta y solo cerrada y cancelada son finales", () => {
		for (const s of WORK_ORDER_STATUSES) expect(WORK_ORDER_STATUS_LABELS[s]).toBeTruthy();
		expect([...TERMINAL_STATUSES]).toEqual(["closed", "cancelled"]);
		expect(WORK_ORDER_STATUSES.filter(isPending)).toEqual(["scheduled"]);
	});

	it("explica los motivos de cancelación automáticos", () => {
		expect(cancelReasonLabel(CARRIED_OVER)).toMatch(/ciclo siguiente/);
		expect(cancelReasonLabel(BATCH_UNDONE)).toMatch(/deshizo/);
		expect(cancelReasonLabel("Obra")).toBe("Obra");
		expect(cancelReasonLabel(null)).toBe("");
	});
});
