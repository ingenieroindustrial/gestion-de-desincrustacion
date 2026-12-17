import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { PChartResult } from "../../../shared/kpi/p-chart.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { api } from "../../lib/api.ts";

/** Filtros del tablero en la URL: se comparten con la profundización y la sala de situación. */
export const dashboardSearchSchema = z.object({
	semanas: z.enum(["4", "8", "13", "26"]).optional().catch(undefined),
	sede: z.string().max(64).optional().catch(undefined),
	servicio: z.string().max(64).optional().catch(undefined),
	tipo: z.string().max(64).optional().catch(undefined),
	cuadrilla: z.string().max(64).optional().catch(undefined),
	calor: z.string().max(40).optional().catch(undefined),
});
export type DashboardSearch = z.infer<typeof dashboardSearchSchema>;

export const drillSearchSchema = dashboardSearchSchema.extend({
	indicador: z.string().max(40).catch("program_compliance"),
	semana: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional()
		.catch(undefined),
	tramo: z.enum(["lt24h", "d1to3", "gt3d"]).optional().catch(undefined),
});
export type DrillSearch = z.infer<typeof drillSearchSchema>;

export function apiParams(s: DashboardSearch & Partial<DrillSearch>): URLSearchParams {
	const p = new URLSearchParams({ weeks: s.semanas ?? "13" });
	if (s.sede) p.set("siteId", s.sede);
	if (s.servicio) p.set("unitId", s.servicio);
	if (s.tipo) p.set("assetTypeId", s.tipo);
	if (s.cuadrilla) p.set("crewId", s.cuadrilla);
	if (s.calor) p.set("heat", s.calor);
	if (s.indicador) p.set("metric", s.indicador);
	if (s.semana) p.set("week", s.semana);
	if (s.tramo) p.set("bucket", s.tramo);
	return p;
}

export interface IndicatorData {
	key: string;
	label: string;
	unit: "ratio" | "average" | "count" | "hours";
	higherIsBetter: boolean;
	formula: string;
	value: number | null;
	previous: number | null;
	numerator: number;
	denominator: number;
	trend: Array<number | null>;
	target: number | null;
	targetIsExample: boolean;
	meetsTarget: boolean | null;
}

export interface PendingCount {
	n: number;
	oldestHours: number | null;
	overThreshold: number;
}

export interface DashboardData {
	period: {
		weekCount: number;
		from: string;
		to: string;
		previousFrom: string;
		previousTo: string;
		weeks: string[];
	};
	freshness: { pendingBuckets: number; generatedAt: string };
	filters: {
		siteId: string | null;
		unitId: string | null;
		assetTypeId: string | null;
		crewId: string | null;
		heat: string;
		sites: { id: string; name: string }[];
		units: { id: string; name: string; siteId: string; floor: string }[];
		assetTypes: { id: string; name: string; class: "room" | "equipment" }[];
		crews: { id: string; name: string; siteId: string }[];
		heatOptions: { key: string; label: string }[];
	};
	indicators: IndicatorData[];
	live: {
		overdue: {
			total: number;
			buckets: { key: "lt24h" | "d1to3" | "gt3d"; label: string; n: number }[];
		};
		signaturePending: PendingCount;
		unfitOpen: PendingCount;
		escalated: PendingCount;
		cycleHours: { n: number; median: number | null; p90: number | null };
		coverage: {
			total: number;
			covered: number;
			value: number | null;
			target: number | null;
			targetIsExample: boolean;
		};
		acceptedNonconformities: number;
	};
	rluByModel: { model: string; n: number; median: number; p90: number }[];
	pChart: PChartResult;
	heatmap: Array<{
		unitId: string;
		unit: string;
		site: string;
		cells: Array<{ p: number | null; n: number }>;
	}>;
	issuesPareto: Array<{
		code: string;
		label: string;
		n: number;
		share: number;
		cumulative: number;
	}>;
	hotspots: Array<{
		checkpointId: string;
		checkpoint: string;
		assetType: string;
		fails: number;
		n: number;
		failRate: number;
	}>;
	hotspotMinReadings: number;
}

export interface DrillItem {
	id?: string;
	assetId?: string;
	code?: string;
	status?: WorkOrderStatus;
	scheduledDate?: string;
	windowEnd?: string;
	closedAt?: string | null;
	assetCode: string;
	assetName: string;
	unitName: string;
	meets: boolean;
	detail?: string;
	hours?: number;
	everyDays?: number;
	lastClosed?: string | null;
}

export interface DrillData {
	metric: string;
	label: string;
	formula?: string;
	from: string;
	to: string;
	total: number;
	items: DrillItem[];
}

export interface FloorRoom {
	assetId: string;
	code: string;
	name: string;
	isolation: boolean;
	orderId: string | null;
	orderCode: string | null;
	status: WorkOrderStatus | null;
	scheduledDate: string | null;
	overdue: boolean;
	atp: "pass" | "caution" | "fail" | null;
}

export interface FloorPlanData {
	site: { id: string; name: string } | null;
	sites: { id: string; name: string }[];
	floors: Array<{
		level: number;
		name: string;
		units: Array<{ id: string; name: string; rooms: FloorRoom[] }>;
	}>;
	generatedAt: string;
}

export interface RluBox {
	checkpointId: string;
	checkpoint: string;
	surface: string;
	model: string;
	n: number;
	min: number;
	max: number;
	p10: number;
	p25: number;
	p50: number;
	p75: number;
	p90: number;
	passMax: number | null;
	cautionMax: number | null;
}

/** Refresco cada 60 s en el escritorio; la sala de situación usa el mismo intervalo. */
export const REFRESH_MS = 60_000;

export const dashboardQuery = (s: DashboardSearch) =>
	queryOptions({
		queryKey: ["dashboard", "overview", apiParams(s).toString()],
		queryFn: () => api<DashboardData>(`/dashboard?${apiParams(s)}`),
		refetchInterval: REFRESH_MS,
		placeholderData: keepPreviousData,
	});

export const drillQuery = (s: DrillSearch) =>
	queryOptions({
		queryKey: ["dashboard", "drill", apiParams(s).toString()],
		queryFn: () => api<DrillData>(`/dashboard/drill?${apiParams(s)}`),
	});

export const floorPlanQuery = (siteId: string | undefined) =>
	queryOptions({
		queryKey: ["dashboard", "floor-plan", siteId ?? ""],
		queryFn: () =>
			api<FloorPlanData>(
				`/dashboard/floor-plan${siteId ? `?siteId=${encodeURIComponent(siteId)}` : ""}`,
			),
		refetchInterval: REFRESH_MS,
		placeholderData: keepPreviousData,
	});

export const rluQuery = (s: DashboardSearch) =>
	queryOptions({
		queryKey: ["dashboard", "rlu", apiParams(s).toString()],
		queryFn: () => api<{ items: RluBox[] }>(`/dashboard/rlu-distribution?${apiParams(s)}`),
		placeholderData: keepPreviousData,
	});
