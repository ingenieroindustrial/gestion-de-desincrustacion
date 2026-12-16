import type { WorkOrderStatus } from "./states.ts";
import { TERMINAL_STATUSES } from "./states.ts";

/**
 * Eventos que disparan transiciones. Cada uno corresponde a un endpoint
 * explícito de la API (§8); nunca hay un `PATCH status` genérico.
 */
export type WorkOrderEvent =
	| { type: "assign" }
	| { type: "reassign" }
	| { type: "cancel"; reason: string }
	| { type: "start"; scannedAssetMatches: boolean }
	| { type: "report_issue"; reasonCode: string }
	| { type: "reschedule" }
	| { type: "finish_cleaning" }
	| { type: "record_atp_result"; allConforming: boolean }
	| { type: "finish_rework" }
	| { type: "authorize_extra_attempt" }
	| { type: "accept_nonconformity"; justification: string }
	| { type: "biomed_result"; result: "fit" | "fit_with_notes" | "unfit" }
	| { type: "reverify_after_maintenance" }
	| { type: "sign_handover" }
	| { type: "reject_handover"; reason: string };

/** Datos de la OD y de la configuración que condicionan las transiciones. */
export interface TransitionContext {
	/** Si el tipo de activo exige verificación biomédica (ADR 0005: por defecto sí). */
	requiresBiomedCheck: boolean;
	/** Número de reprocesos ya realizados en esta OD. */
	reworkCount: number;
	/** Máximo de reprocesos antes de escalar (configurable; ADR 0011: 2). */
	maxReworkAttempts: number;
	/** Intentos extra autorizados por Coordinación desde ESCALADA. */
	extraAttemptsAuthorized: number;
}

export type TransitionErrorCode =
	| "terminal_state"
	| "invalid_transition"
	| "asset_mismatch"
	| "reason_required";

export type TransitionResult =
	| { ok: true; to: WorkOrderStatus; escalated?: boolean }
	| { ok: false; code: TransitionErrorCode; message: string };

const fail = (code: TransitionErrorCode, message: string): TransitionResult => ({
	ok: false,
	code,
	message,
});
const to = (status: WorkOrderStatus): TransitionResult => ({ ok: true, to: status });

const isBlank = (text: string) => text.trim().length === 0;

/** Estado al que va la OD cuando la luminometría queda conforme. */
const afterConforming = (ctx: TransitionContext): WorkOrderStatus =>
	ctx.requiresBiomedCheck ? "pending_biomed" : "pending_handover";

/** Límite total de reprocesos, sumando los intentos extra autorizados. */
const reworkLimit = (ctx: TransitionContext) => ctx.maxReworkAttempts + ctx.extraAttemptsAuthorized;

/**
 * Calcula la transición de una OD. Es una función pura: no muta nada y la usan
 * cliente y servidor. El servidor es la autoridad final.
 */
export function transition(
	from: WorkOrderStatus,
	event: WorkOrderEvent,
	ctx: TransitionContext,
): TransitionResult {
	if (TERMINAL_STATUSES.has(from)) {
		return fail(
			"terminal_state",
			"La orden está cerrada o cancelada y no admite cambios. Use una adenda.",
		);
	}

	switch (event.type) {
		case "assign":
			return from === "scheduled" ? to("assigned") : invalid(from, event);

		case "reassign":
			// Cambia cuadrilla u operario sin salir de ASIGNADA (ADR 0021).
			return from === "assigned" ? to("assigned") : invalid(from, event);

		case "cancel":
			// Desde PROGRAMADA (§3) y desde ASIGNADA (ADR 0021), siempre con motivo.
			if (from !== "scheduled" && from !== "assigned") return invalid(from, event);
			return isBlank(event.reason)
				? fail("reason_required", "Indique el motivo de la cancelación.")
				: to("cancelled");

		case "start":
			if (from !== "assigned") return invalid(from, event);
			return event.scannedAssetMatches
				? to("in_progress")
				: fail(
						"asset_mismatch",
						"El código QR no corresponde al activo de esta orden. Verifique el activo antes de iniciar.",
					);

		case "report_issue":
			if (from !== "assigned") return invalid(from, event);
			return isBlank(event.reasonCode)
				? fail("reason_required", "Seleccione el motivo de la novedad.")
				: to("not_executed");

		case "reschedule":
			return from === "not_executed" ? to("scheduled") : invalid(from, event);

		case "finish_cleaning":
			return from === "in_progress" ? to("pending_atp") : invalid(from, event);

		case "record_atp_result": {
			if (from !== "pending_atp") return invalid(from, event);
			if (event.allConforming) return to(afterConforming(ctx));
			if (ctx.reworkCount >= reworkLimit(ctx))
				return { ok: true, to: "escalated", escalated: true };
			return to("rework");
		}

		case "finish_rework":
			return from === "rework" ? to("pending_atp") : invalid(from, event);

		case "authorize_extra_attempt":
			return from === "escalated" ? to("rework") : invalid(from, event);

		case "accept_nonconformity":
			if (from !== "escalated") return invalid(from, event);
			return isBlank(event.justification)
				? fail("reason_required", "La aceptación de una no conformidad exige una justificación.")
				: to("pending_handover");

		case "biomed_result":
			if (from !== "pending_biomed") return invalid(from, event);
			return event.result === "unfit" ? to("unfit") : to("pending_handover");

		case "reverify_after_maintenance":
			return from === "unfit" ? to("pending_biomed") : invalid(from, event);

		case "sign_handover":
			return from === "pending_handover" ? to("closed") : invalid(from, event);

		case "reject_handover":
			if (from !== "pending_handover") return invalid(from, event);
			return isBlank(event.reason)
				? fail("reason_required", "Indique el motivo del rechazo.")
				: to("rework");
	}
}

function invalid(from: WorkOrderStatus, event: WorkOrderEvent): TransitionResult {
	return fail(
		"invalid_transition",
		`La acción "${event.type}" no está permitida en el estado "${from}".`,
	);
}

/** Lista de eventos permitidos desde un estado (útil para mostrar acciones). */
export const ALLOWED_EVENTS: Record<WorkOrderStatus, ReadonlyArray<WorkOrderEvent["type"]>> = {
	scheduled: ["assign", "cancel"],
	assigned: ["start", "report_issue", "reassign", "cancel"],
	in_progress: ["finish_cleaning"],
	pending_atp: ["record_atp_result"],
	rework: ["finish_rework"],
	escalated: ["authorize_extra_attempt", "accept_nonconformity"],
	pending_biomed: ["biomed_result"],
	unfit: ["reverify_after_maintenance"],
	pending_handover: ["sign_handover", "reject_handover"],
	closed: [],
	not_executed: ["reschedule"],
	cancelled: [],
};
