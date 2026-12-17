import type { WorkOrderStatus } from "./states.ts";
import { TERMINAL_STATUSES } from "./states.ts";

/**
 * Eventos que disparan transiciones. Cada uno corresponde a un endpoint
 * explícito de la API (§8); nunca hay un `PATCH status` genérico.
 * Flujo de campo a cargo de Biomédica (ADR 0022).
 */
export type WorkOrderEvent =
	| { type: "assign" }
	| { type: "reassign" }
	| { type: "cancel"; reason: string }
	| { type: "register_execution"; scannedAssetMatches: boolean }
	| { type: "report_issue"; reasonCode: string }
	| { type: "reschedule" }
	| { type: "record_atp_result"; allConforming: boolean }
	| { type: "finish_rework" }
	| { type: "authorize_extra_attempt" }
	| { type: "accept_nonconformity"; justification: string }
	| { type: "reverify_equipment"; allFit: boolean }
	| { type: "sign_handover" }
	| { type: "reject_handover"; reason: string };

/** Datos de la OD y de la configuración que condicionan las transiciones. */
export interface TransitionContext {
	/** Algún equipo de la OD quedó en un estado funcional que bloquea la entrega (ADR 0022). */
	hasUnfitEquipment: boolean;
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

/** Estados desde los que Biomédica registra la ejecución o una novedad (ADR 0022). */
const NOT_STARTED = new Set<WorkOrderStatus>(["scheduled", "assigned"]);

/** Estado al que va la OD cuando la luminometría queda conforme o se acepta la no conformidad. */
const afterConforming = (ctx: TransitionContext): WorkOrderStatus =>
	ctx.hasUnfitEquipment ? "unfit" : "pending_handover";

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
			if (!NOT_STARTED.has(from)) return invalid(from, event);
			return isBlank(event.reason)
				? fail("reason_required", "Indique el motivo de la cancelación.")
				: to("cancelled");

		case "register_execution":
			if (!NOT_STARTED.has(from)) return invalid(from, event);
			return event.scannedAssetMatches
				? to("pending_atp")
				: fail(
						"asset_mismatch",
						"El código QR no corresponde al activo de esta orden. Verifique el activo antes de registrar.",
					);

		case "report_issue":
			if (!NOT_STARTED.has(from)) return invalid(from, event);
			return isBlank(event.reasonCode)
				? fail("reason_required", "Seleccione el motivo de la novedad.")
				: to("not_executed");

		case "reschedule":
			return from === "not_executed" ? to("scheduled") : invalid(from, event);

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
			// Coordinación acepta la no conformidad (ADR 0022).
			if (from !== "escalated") return invalid(from, event);
			return isBlank(event.justification)
				? fail("reason_required", "La aceptación de una no conformidad exige una justificación.")
				: to(afterConforming(ctx));

		case "reverify_equipment":
			if (from !== "unfit") return invalid(from, event);
			return to(event.allFit ? "pending_handover" : "unfit");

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

/**
 * Lista de eventos permitidos desde un estado (útil para mostrar acciones).
 * EN_EJECUCION y PENDIENTE_VERIFICACION_BIOMEDICA salieron del flujo (ADR 0022).
 */
export const ALLOWED_EVENTS: Record<WorkOrderStatus, ReadonlyArray<WorkOrderEvent["type"]>> = {
	scheduled: ["assign", "register_execution", "report_issue", "cancel"],
	assigned: ["register_execution", "report_issue", "reassign", "cancel"],
	in_progress: [],
	pending_atp: ["record_atp_result"],
	rework: ["finish_rework"],
	escalated: ["authorize_extra_attempt", "accept_nonconformity"],
	pending_biomed: [],
	unfit: ["reverify_equipment"],
	pending_handover: ["sign_handover", "reject_handover"],
	closed: [],
	not_executed: ["reschedule"],
	cancelled: [],
};
