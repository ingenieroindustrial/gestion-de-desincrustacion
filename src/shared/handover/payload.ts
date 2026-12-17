import { canonicalJson, sha256Hex } from "./canonical.ts";

/**
 * Contenido que firma el receptor (ADR 0023). Es la OD completa tal como quedó,
 * sin datos de pacientes. Su JSON canónico se guarda y se firma con SHA-256.
 */
export interface HandoverPayload {
	schema: 1;
	workOrder: {
		id: string;
		code: string;
		kind: string;
		scheduledDate: string;
		attempts: number;
		reworkCount: number;
		extraAttempts: number;
	};
	asset: {
		id: string;
		code: string;
		name: string;
		class: string;
		site: string;
		unit: string;
		floor: string;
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
	readings: {
		attempt: number;
		checkpoint: string;
		rlu: number;
		band: string;
		thresholdVersion: number;
		luminometer: string;
		swabLot: string;
		measuredBy: string;
		measuredAt: string;
	}[];
	acceptance: { acceptedBy: string; justification: string; acceptedAt: string } | null;
	photos: { kind: string; attempt: number; sha256: string; capturedAt: string }[];
	receiver: {
		kind: "user" | "external";
		userId: string | null;
		fullName: string;
		documentType: string | null;
		documentNumber: string | null;
		jobTitle: string | null;
		unitName: string | null;
	};
	presentedBy: string;
	signatureSha256: string;
	policyVersion: number;
	signedAt: string;
}

export async function hashPayload(
	payload: HandoverPayload,
): Promise<{ json: string; sha256: string }> {
	const json = canonicalJson(payload);
	return { json, sha256: await sha256Hex(json) };
}
