import { TERMINAL_STATUSES, type WorkOrderStatus } from "./states.ts";

/**
 * Eventos que disparan transiciones. Cada uno corresponde a un endpoint explícito de la
 * API (§8); nunca hay un `PATCH status` genérico. Flujo simplificado en el ADR 0028.
 */
export type WorkOrderEvent =
	| { type: "mark_done" }
	| { type: "mark_pending"; signatures: number }
	| { type: "close"; delivered: boolean; received: boolean }
	| { type: "cancel"; reason: string };

export type TransitionErrorCode =
	| "terminal_state"
	| "invalid_transition"
	| "round_signed"
	| "signatures_missing"
	| "reason_required";

export type TransitionResult =
	| { ok: true; to: WorkOrderStatus }
	| { ok: false; code: TransitionErrorCode; message: string };

const fail = (code: TransitionErrorCode, message: string): TransitionResult => ({
	ok: false,
	code,
	message,
});
const to = (status: WorkOrderStatus): TransitionResult => ({ ok: true, to: status });

/**
 * Calcula la transición de una OD. Es una función pura: no muta nada y la usan
 * cliente y servidor. El servidor es la autoridad final.
 */
export function transition(from: WorkOrderStatus, event: WorkOrderEvent): TransitionResult {
	if (TERMINAL_STATUSES.has(from))
		return fail(
			"terminal_state",
			"La orden está cerrada o cancelada y no admite cambios. Use una adenda.",
		);
	switch (event.type) {
		case "mark_done":
			return from === "scheduled"
				? to("done")
				: fail("invalid_transition", "La orden ya está marcada como realizada.");
		case "mark_pending":
			if (from !== "done") return fail("invalid_transition", "La orden ya está pendiente.");
			return event.signatures > 0
				? fail(
						"round_signed",
						"La ronda ya tiene firmas. Quite las firmas antes de devolver la orden a pendiente.",
					)
				: to("scheduled");
		case "close":
			if (from !== "done")
				return fail("invalid_transition", "Primero marque la orden como realizada.");
			return event.delivered && event.received
				? to("closed")
				: fail("signatures_missing", "Faltan las firmas de quien entrega y de quien recibe.");
		case "cancel":
			if (from !== "scheduled")
				return fail("invalid_transition", "Solo se cancelan órdenes pendientes.");
			return event.reason.trim().length === 0
				? fail("reason_required", "Indique el motivo de la cancelación.")
				: to("cancelled");
	}
}

/** Eventos permitidos desde un estado (útil para mostrar acciones). */
export const ALLOWED_EVENTS: Record<WorkOrderStatus, ReadonlyArray<WorkOrderEvent["type"]>> = {
	scheduled: ["mark_done", "cancel"],
	done: ["mark_pending", "close"],
	closed: [],
	cancelled: [],
};
