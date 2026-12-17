import { queryOptions } from "@tanstack/react-query";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { ApiProblem, api, type ProblemBody } from "../../lib/api.ts";

/** Tipos y consultas de la entrega (ADR 0023). */

export interface HandoverReading {
	attempt: number;
	checkpointId: string;
	checkpoint: string;
	category: string;
	rlu: number;
	band: "pass" | "caution" | "fail";
	thresholdVersion: number;
	passMax: number;
	cautionMax: number | null;
	luminometer: string;
	swabLot: string;
	measuredBy: string;
	measuredAt: string;
}

export interface Policy {
	version: number;
	title: string;
	body: string;
	acceptanceText: string;
	isExample: boolean;
	publishedAt: string | null;
}

export interface Addendum {
	id: string;
	reason: string;
	body: string;
	signedBy: string;
	signedAt: string;
}

export interface HandoverDetail {
	order: {
		id: string;
		code: string;
		status: WorkOrderStatus;
		kind: string;
		scheduledDate: string;
		attempt: number;
		reworkCount: number;
		extraAttempts: number;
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
	execution: {
		executedBy: string;
		capturedAt: string;
		notes: string | null;
		scanMethod: string | null;
	} | null;
	equipment: {
		assetCode: string;
		name: string;
		stage: string;
		physicalState: string;
		functionalState: string;
		maintenanceReport: string | null;
		unfit: boolean;
		capturedAt: string;
	}[];
	readings: HandoverReading[];
	attempts: number;
	acceptance: { acceptedBy: string; justification: string; acceptedAt: string } | null;
	photos: { id: string; kind: "before" | "after"; attempt: number; capturedAt: string }[];
	rejections: { reason: string; receiverName: string | null; signedAt: string }[];
	addenda: Addendum[];
	receivers: { id: string; fullName: string; jobTitle: string | null; hasPin: boolean }[];
	policy: Policy;
	certificate: {
		code: string;
		status: "pending" | "ready";
		generatedAt: string | null;
		payloadSha256: string;
		signedAt: string;
		receiverName: string;
		verificationUrl: string;
	} | null;
	settings: { geolocation: boolean };
}

export interface SignResult {
	status: "closed";
	handoverId: string;
	verificationCode: string;
	verificationUrl: string;
	payloadSha256: string;
	signedAt: string;
	certificateStatus: "pending" | "ready";
}

export interface PendingHandover {
	id: string;
	code: string;
	scheduledDate: string;
	readySince: string;
	assetCode: string;
	assetName: string;
	assetClass: "room" | "equipment";
	unit: string;
	floor: string;
	site: string;
}

export interface Verification {
	verificationCode: string;
	valid: boolean;
	hashMatches: boolean;
	payloadSha256: string;
	workOrderCode: string;
	asset: { code: string; name: string; unit: string; site: string };
	signedAt: string;
	policyVersion: number;
	receiverKind: "user" | "external";
	certificateReady: boolean;
	addenda: { signedAt: string }[];
}

export const handoverQuery = (id: string) =>
	queryOptions({
		queryKey: ["handover", id],
		queryFn: () => api<HandoverDetail>(`/handover/orders/${id}`),
	});

export const pendingHandoversQuery = queryOptions({
	queryKey: ["handover", "pending"],
	queryFn: () => api<{ orders: PendingHandover[] }>("/handover/pending"),
});

export const pinStateQuery = queryOptions({
	queryKey: ["auth", "pin"],
	queryFn: () => api<{ hasPin: boolean; lockedUntil: string | null }>("/auth/pin"),
});

/** Envía la firma con una clave de idempotencia: un doble toque no firma dos veces. */
export async function postWithKey<T>(path: string, body: unknown, key: string): Promise<T> {
	let response: Response;
	try {
		response = await fetch(`/api/v1${path}`, {
			method: "POST",
			credentials: "same-origin",
			headers: { "content-type": "application/json", "idempotency-key": key },
			body: JSON.stringify(body),
		});
	} catch {
		throw new ApiProblem({
			title: "Sin conexión con el servidor",
			status: 0,
			code: "network_error",
			detail:
				"La firma necesita señal: la hora y el resumen los fija el servidor. Busque cobertura e intente de nuevo.",
		});
	}
	const data = (await response.json().catch(() => null)) as unknown;
	if (!response.ok) {
		throw new ApiProblem(
			(data as ProblemBody | null) ?? {
				title: "Error del servidor",
				status: response.status,
				code: "http_error",
				detail: "Intente de nuevo en unos minutos.",
			},
		);
	}
	return data as T;
}
