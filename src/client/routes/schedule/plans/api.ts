import { useQuery } from "@tanstack/react-query";
import type { Holiday } from "../../../../shared/scheduling/holidays.ts";
import type {
	PlanContext,
	PlanRules,
	SchedulePlanInput,
} from "../../../../shared/scheduling/plan.ts";
import type { Recurrence } from "../../../../shared/scheduling/recurrence.ts";
import { api, ApiProblem } from "../../../lib/api.ts";

export interface SavedPlan extends PlanRules {
	id: string;
	name: string;
	siteId: string;
	recurrence: Recurrence;
	rrule: string;
}

export interface PlanContextResponse {
	plan: SavedPlan;
	context: PlanContext & { inRoomExcluded: number };
	maxBatchWriteShare: number;
	writesPerOrder: number;
}

export type BatchStatus = "staging" | "active" | "undone" | "discarded";
export interface Batch {
	id: string;
	source: "plan" | "import" | "bulk_edit";
	planId: string | null;
	planName: string | null;
	siteId: string;
	siteName: string;
	status: BatchStatus;
	expectedChunks: number;
	receivedChunks: number;
	workOrderCount: number;
	summary: {
		months?: string[];
		fileName?: string;
		expectedOrders?: number;
		chunks?: Record<string, { orders: number; conflicts: number; moved: number }>;
		action?: { action: "reassign" | "move" | "window" | "cancel"; days?: number };
		undo?: UndoResult;
	};
	activatedAt: string | null;
	undoneAt: string | null;
	undoneByName: string | null;
	createdAt: string;
	createdByName: string | null;
	undoable: boolean;
}
export interface UndoResult {
	cancelled?: number;
	restored?: number;
	kept: { code: string; status: string }[];
}

export const BATCHES_KEY = ["schedule-batches"] as const;

export function savePlan(body: SchedulePlanInput) {
	return api<SavedPlan>("/schedule-plans", { method: "POST", body });
}

export function usePlanContext(planId: string | null) {
	return useQuery({
		queryKey: ["schedule-plans", planId, "context"],
		queryFn: () => api<PlanContextResponse>(`/schedule-plans/${planId}/context`),
		enabled: planId !== null,
		staleTime: 60_000,
	});
}

export function useBatches() {
	return useQuery({
		queryKey: BATCHES_KEY,
		queryFn: () => api<{ items: Batch[]; nextBefore: string | null }>("/schedule-batches"),
	});
}

export function useHolidays(year: number) {
	return useQuery({
		queryKey: ["holidays", year],
		queryFn: () => api<{ year: number; items: Holiday[] }>(`/holidays?year=${year}`),
	});
}

export interface ConfirmProgress {
	batchId: string | null;
	done: string[];
	months: string[];
	current: string | null;
}

/**
 * Confirma un plan por tramos (ADR 0019): abre el lote, envía un tramo por mes y lo
 * activa. Se puede reanudar con el mismo lote; un tramo ya recibido cuenta como hecho.
 */
export async function confirmPlan(
	planId: string,
	expectedOrders: number,
	progress: ConfirmProgress,
	onProgress: (p: ConfirmProgress) => void,
): Promise<Batch> {
	let p = progress;
	if (!p.batchId) {
		const batch = await api<Batch>("/schedule-batches", {
			method: "POST",
			body: { planId, expectedOrders },
		});
		p = { ...p, batchId: batch.id, months: batch.summary.months ?? [] };
		onProgress(p);
	}
	for (const month of p.months) {
		if (p.done.includes(month)) continue;
		p = { ...p, current: month };
		onProgress(p);
		try {
			await api(`/schedule-batches/${p.batchId}/chunks`, { method: "POST", body: { month } });
		} catch (e) {
			if (!(e instanceof ApiProblem && e.problem.code === "chunk_already_received")) throw e;
		}
		p = { ...p, done: [...p.done, month], current: null };
		onProgress(p);
	}
	return api<Batch>(`/schedule-batches/${p.batchId}/activate`, { method: "POST" });
}
