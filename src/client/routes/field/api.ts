import { queryOptions } from "@tanstack/react-query";
import type { Band, SurfaceCategory } from "../../../shared/bands/evaluate.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { api } from "../../lib/api.ts";

export interface ShiftOrder {
	id: string;
	code: string;
	status: WorkOrderStatus;
	priority: number;
	kind: string;
	scheduledDate: string;
	windowStart: string;
	windowEnd: string;
	attempt: number;
	reworkCount: number;
	asset: { code: string; name: string; class: "room" | "equipment" };
	unit: string;
	floor: string;
	site: string;
}

export interface CheckpointToMeasure {
	id: string;
	name: string;
	category: SurfaceCategory;
	thresholds: {
		id: string;
		passMax: number;
		cautionMax: number | null;
		version: number;
		isExample: boolean;
	} | null;
	history: number[];
}

export interface OrderDetail {
	order: {
		id: string;
		code: string;
		status: WorkOrderStatus;
		attempt: number;
		reworkCount: number;
		maxReworkAttempts: number;
		windowStart: string;
		windowEnd: string;
		requiresBiomedCheck: boolean;
	};
	asset: {
		id: string;
		code: string;
		name: string;
		class: "room" | "equipment";
		typeName: string;
		unit: string;
		floor: string;
		site: string;
	};
	luminometerModel: string;
	checkpoints: CheckpointToMeasure[];
	luminometers: {
		id: string;
		serial: string;
		model: string;
		verificationDueAt: string | null;
		verificationOverdue: boolean;
	}[];
	swabLots: { id: string; lot: string; expiresAt: string }[];
}

export interface AtpResult {
	status: WorkOrderStatus;
	escalated: boolean;
	attempt: number;
	allConforming: boolean;
	failingCheckpointIds: string[];
	cautionCheckpointIds: string[];
	readings: { checkpointId: string; rlu: number; band: Band }[];
}

export const shiftQuery = queryOptions({
	queryKey: ["field", "shift"],
	queryFn: () => api<{ date: string; orders: ShiftOrder[] }>("/field/shift"),
});

export const orderQuery = (id: string) =>
	queryOptions({
		queryKey: ["field", "order", id],
		queryFn: () => api<OrderDetail>(`/field/orders/${id}`),
	});

export const CATEGORY_LABELS: Record<SurfaceCategory, string> = {
	near_patient: "Cercana al paciente",
	high_touch: "Alto contacto",
	environmental: "Ambiental",
};
