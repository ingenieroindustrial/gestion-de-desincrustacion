import { queryOptions } from "@tanstack/react-query";
import type { RoundContent, SignatureRole } from "../../../shared/round/schemas.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { cachedApi } from "../../offline/cache.ts";

export interface RoundOrder {
	id: string;
	code: string;
	status: WorkOrderStatus;
	scheduledDate: string;
	doneAt: string | null;
	closedAt: string | null;
	assetId: string;
	assetCode: string;
	assetName: string;
	assetClass: "room" | "equipment";
	unitId: string;
	unitName: string;
	floorName: string;
	siteId: string;
	siteName: string;
	/** Habitación del equipo. Falta en las copias guardadas sin conexión antes del ADR 0045. */
	roomId?: string | null;
	roomCode?: string | null;
	roomName?: string | null;
}

export interface RoundSignature {
	role: SignatureRole;
	fullName: string;
	jobTitle: string | null;
	signatureSvg: string;
	contentSha256: string;
	signedAt: string;
}

export type StoredRound = RoundContent & {
	filledBy?: string;
	capturedAt?: string;
	receivedAt?: string;
	signatures: RoundSignature[];
};

export interface RoundDetail {
	order: RoundOrder;
	round: StoredRound | null;
	suggestions: {
		specificLocation: string;
		equipment: { name: string; serial: string | null }[];
		surfaces: string[];
		/** Falta en las copias guardadas sin conexión antes del ADR 0031. */
		minutes?: number;
	};
	rluLimit: number | null;
	policy: { title: string; acceptanceText: string } | null;
	addenda: { id: string; reason: string; body: string; signedAt: string; author: string }[];
	offlineCopy?: string;
}

export const ROUNDS_KEY = ["rounds"] as const;

export const roundQuery = (id: string) =>
	queryOptions({
		queryKey: [...ROUNDS_KEY, id],
		queryFn: () => cachedApi<RoundDetail>(`/rounds/${id}`),
		networkMode: "always",
	});

export interface DayEquipment {
	code: string;
	name: string;
	serial: string;
	unitName: string;
}

/** Equipos realizados el día de la ronda, los que se le pueden agregar (ADR 0035). */
export const dayEquipmentQuery = (id: string, date: string) =>
	queryOptions({
		queryKey: [...ROUNDS_KEY, id, "equipment", date],
		queryFn: () => cachedApi<{ items: DayEquipment[] }>(`/rounds/${id}/equipment?date=${date}`),
		networkMode: "always",
		enabled: date !== "",
	});

/**
 * La firma se muestra como imagen, nunca como HTML: el navegador no ejecuta nada de lo que
 * pudiera venir dentro del SVG.
 */
export const signatureSrc = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
