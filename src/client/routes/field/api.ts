import { queryOptions } from "@tanstack/react-query";
import type { Band, SurfaceCategory } from "../../../shared/bands/evaluate.ts";
import type { IssueReason } from "../../../shared/field/settings.ts";
import type { PhotoKind } from "../../../shared/field/schemas.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { cachedApi } from "../../offline/cache.ts";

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
	extraAttempts: number;
	maxReworkAttempts: number;
	overdue: boolean;
	asset: { id: string; code: string; name: string; class: "room" | "equipment"; qrToken: string };
	unit: string;
	floor: string;
	site: string;
}

export interface ShiftData {
	date: string;
	orders: ShiftOrder[];
	offlineCopy?: string;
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

export interface EquipmentItem {
	id: string;
	code: string;
	name: string;
	serial: string | null;
	outOfService: boolean;
}

export interface EquipmentCheck {
	assetId: string;
	code: string;
	name: string;
	stage: "execution" | "reverification";
	physicalState: string;
	functionalState: string;
	maintenanceReport: string | null;
	notes: string | null;
	unfit: boolean;
	capturedAt: string;
}

export interface FieldConfig {
	physicalStates: string[];
	functionalStates: string[];
	blockingFunctionalStates: string[];
	issueReasons: IssueReason[];
	photosRequired: boolean;
	photosMaxPerOrder: number;
	maxBackdateHours: number;
	cautionCountsAsPass: boolean;
}

export interface OrderDetail {
	order: {
		id: string;
		code: string;
		status: WorkOrderStatus;
		kind: string;
		scheduledDate: string;
		attempt: number;
		reworkCount: number;
		extraAttempts: number;
		maxReworkAttempts: number;
		windowStart: string;
		windowEnd: string;
	};
	asset: {
		id: string;
		code: string;
		name: string;
		class: "room" | "equipment";
		qrToken: string;
		typeName: string;
		unit: string;
		floor: string;
		site: string;
	};
	equipment: EquipmentItem[];
	checks: EquipmentCheck[];
	execution: {
		capturedAt: string;
		notes: string | null;
		scanMethod: "qr" | "code" | null;
		executedBy: string;
	} | null;
	issue: {
		reason: string;
		detail: string | null;
		suggestedDate: string;
		capturedAt: string;
	} | null;
	acceptance: { justification: string; acceptedAt: string; acceptedBy: string } | null;
	/** Último rechazo de la entrega, cuando la OD volvió a REPROCESO por él (ADR 0023). */
	rejection?: { reason: string; receiverName: string | null; rejectedAt: string } | null;
	photos: { id: string; kind: PhotoKind; attempt: number; capturedAt: string }[];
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
	settings: FieldConfig;
	offlineCopy?: string;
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
	queryFn: () => cachedApi<ShiftData>("/field/shift"),
	networkMode: "always",
});

export const orderQuery = (id: string) =>
	queryOptions({
		queryKey: ["field", "order", id],
		queryFn: () => cachedApi<OrderDetail>(`/field/orders/${id}`),
		networkMode: "always",
	});

export const CATEGORY_LABELS: Record<SurfaceCategory, string> = {
	near_patient: "Cercana al paciente",
	high_touch: "Alto contacto",
	environmental: "Ambiental",
};
