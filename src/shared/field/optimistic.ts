import { transition, type WorkOrderEvent } from "../work-order/state-machine.ts";
import type { WorkOrderStatus } from "../work-order/states.ts";

/**
 * Acciones de campo que esperan en la cola del teléfono. Solo llevan lo que
 * cambia el estado de la OD; el cuerpo completo viaja aparte.
 */
export type PendingAction =
	| { kind: "execution"; unfitEquipment: boolean }
	| { kind: "issue" }
	| { kind: "rework_done" }
	| { kind: "atp"; allConforming: boolean }
	| { kind: "reverify"; allFit: boolean }
	| { kind: "photo" };

export interface ProjectionBase {
	status: WorkOrderStatus;
	attempt: number;
	reworkCount: number;
	maxReworkAttempts: number;
	extraAttemptsAuthorized: number;
	hasUnfitEquipment: boolean;
}

export interface Projection extends ProjectionBase {
	/** Acciones que la máquina de estados ya no acepta: el servidor las rechazará. */
	conflicts: number;
}

function eventFor(action: PendingAction): WorkOrderEvent | null {
	switch (action.kind) {
		case "execution":
			return { type: "register_execution", scannedAssetMatches: true };
		case "issue":
			return { type: "report_issue", reasonCode: "pending" };
		case "rework_done":
			return { type: "finish_rework" };
		case "atp":
			return { type: "record_atp_result", allConforming: action.allConforming };
		case "reverify":
			return { type: "reverify_equipment", allFit: action.allFit };
		case "photo":
			return null;
	}
}

/**
 * Estado que mostrará la OD cuando el servidor reciba la cola, calculado con la
 * misma máquina de estados (§4.3: el campo funciona sin conexión). El servidor
 * sigue siendo la autoridad: si discrepa, gana él y se avisa.
 */
export function projectOrder(
	base: ProjectionBase,
	actions: ReadonlyArray<PendingAction>,
): Projection {
	const state: Projection = { ...base, conflicts: 0 };
	for (const action of actions) {
		if (action.kind === "execution") state.hasUnfitEquipment = action.unfitEquipment;
		if (action.kind === "reverify") state.hasUnfitEquipment = !action.allFit;
		const event = eventFor(action);
		if (!event) continue;
		const result = transition(state.status, event, state);
		if (!result.ok) {
			state.conflicts += 1;
			continue;
		}
		if (action.kind === "atp" && !action.allConforming) {
			state.reworkCount += 1;
			state.attempt += 1;
		}
		state.status = result.to;
	}
	return state;
}
