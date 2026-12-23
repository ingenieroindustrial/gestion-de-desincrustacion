import { useQuery } from "@tanstack/react-query";
import type { Holiday } from "../../../../shared/scheduling/holidays.ts";
import { api } from "../../../lib/api.ts";

export type BatchStatus = "staging" | "active" | "undone" | "discarded";
export interface Batch {
	id: string;
	source: "plan" | "monthly" | "import" | "bulk_edit" | "cycle";
	planId: string | null;
	planName: string | null;
	siteId: string;
	siteName: string;
	status: BatchStatus;
	expectedChunks: number;
	receivedChunks: number;
	workOrderCount: number;
	summary: {
		/** Mes AAAA-MM de una programación mensual. */
		month?: string;
		/** Fechas de un ciclo (ADR 0046). */
		cycle?: { startsOn: string; endsOn: string };
		fileName?: string;
		expectedOrders?: number;
		chunks?: Record<string, { orders: number; conflicts: number; moved: number }>;
		action?: { action: string; days?: number };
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
	/** Motivo de un ciclo anulado. */
	reason?: string;
}

export const BATCHES_KEY = ["schedule-batches"] as const;

/** Anula un ciclo: lo pendiente se cancela y lo realizado se conserva (ADR 0047). */
export const cancelCycle = (batchId: string, reason: string) =>
	api<UndoResult & { batch: Batch }>(`/schedule-batches/${batchId}/undo`, {
		method: "POST",
		body: { reason },
	});

export function useBatches(siteId?: string) {
	return useQuery({
		queryKey: [...BATCHES_KEY, siteId ?? ""],
		queryFn: () =>
			api<{ items: Batch[]; nextBefore: string | null }>(
				`/schedule-batches${siteId ? `?siteId=${siteId}` : ""}`,
			),
	});
}

export function useHolidays(year: number) {
	return useQuery({
		queryKey: ["holidays", year],
		queryFn: () => api<{ year: number; items: Holiday[] }>(`/holidays?year=${year}`),
	});
}
