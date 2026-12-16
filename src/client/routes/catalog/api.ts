import { useQuery } from "@tanstack/react-query";
import type { ProtocolStep } from "../../../shared/schemas/catalog.ts";
import { api } from "../../lib/api.ts";

export interface Site {
	id: string;
	name: string;
	address: string | null;
	active: boolean;
}
export interface Floor {
	id: string;
	siteId: string;
	name: string;
	building: string | null;
	level: number;
	active: boolean;
}
export interface Unit {
	id: string;
	floorId: string;
	siteId: string;
	name: string;
	riskLevel: "critical" | "semicritical" | "noncritical";
	windowStart: string;
	windowEnd: string;
	skipSundays: boolean;
	skipHolidays: boolean;
	active: boolean;
}
export interface AssetType {
	id: string;
	class: "room" | "equipment";
	name: string;
	checkpointTemplateId: string | null;
	protocolId: string | null;
	standardMinutes: number;
	requiresBiomedCheck: boolean;
	assetCount: number;
	active: boolean;
}
export interface Asset {
	id: string;
	class: "room" | "equipment";
	assetTypeId: string;
	unitId: string;
	siteId: string;
	code: string;
	name: string;
	qrToken: string;
	roomId: string | null;
	roomCode: string | null;
	roomKind: string | null;
	bedCount: number | null;
	serial: string | null;
	fixedAssetNumber: string | null;
	brand: string | null;
	model: string | null;
	criticality: string | null;
	status: "active" | "out_of_service" | "retired";
	isolationFlag: boolean;
	equipmentCount: number;
	active: boolean;
}
export interface Product {
	id: string;
	name: string;
	activeIngredient: string;
	concentration: string | null;
	contactTimeMin: number | null;
	sanitaryRegistration: string | null;
	isExample: boolean;
	active: boolean;
}
export interface Luminometer {
	id: string;
	brand: string;
	model: string;
	serial: string;
	lastVerifiedAt: string | null;
	verificationDueAt: string | null;
	active: boolean;
}
export interface SwabLot {
	id: string;
	brand: string;
	lot: string;
	expiresAt: string;
	active: boolean;
}
export interface Crew {
	id: string;
	name: string;
	siteId: string;
	shift: string;
	shiftStart: string;
	shiftEnd: string;
	workDays: string;
	capacityMinutes: number;
	memberIds: string | null;
	active: boolean;
}
export interface TemplateCheckpoint {
	id: string;
	name: string;
	surfaceCategory: "near_patient" | "high_touch" | "environmental";
	sortOrder: number;
	hasPhoto: boolean;
}
export interface Template {
	id: string;
	name: string;
	active: boolean;
	version: number | null;
	publishedAt: string | null;
	typeCount: number;
	checkpoints: TemplateCheckpoint[];
}
export interface Protocol {
	id: string;
	name: string;
	active: boolean;
	version: number | null;
	publishedAt: string | null;
	isExample: boolean;
	typeCount: number;
	steps: ProtocolStep[];
}

/** Lista activa de una entidad del catálogo, compartida como opciones de los formularios. */
export function useCatalogList<T>(key: string, path: string) {
	return useQuery({ queryKey: ["catalog", key, ""], queryFn: () => api<T[]>(path) });
}

export const byId = <T extends { id: string }>(rows: T[] | undefined) =>
	new Map((rows ?? []).map((r) => [r.id, r]));
