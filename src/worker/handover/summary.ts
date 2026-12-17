import type { RoleKey } from "../../../db/schema/people.ts";
import type { WorkOrderStatus } from "../../shared/work-order/states.ts";
import { canAccessScope } from "../auth/middleware.ts";
import type { CurrentUser } from "../env.ts";
import { ApiError } from "../http/problem.ts";

/**
 * Resumen completo de una OD para la entrega, el acta y el hash (ADR 0023).
 * Sin datos de pacientes. Lo usan la pantalla de entrega y el acta PDF.
 */
type D1 = D1Database;

/** Roles que pueden presentar, recibir o consultar una entrega. */
export const HANDOVER_ROLES: RoleKey[] = ["biomedical", "receiver", "coordinator", "admin"];

export interface OrderHead {
	id: string;
	code: string;
	status: WorkOrderStatus;
	kind: string;
	scheduledDate: string;
	attempt: number;
	reworkCount: number;
	extraAttempts: number;
	assetId: string;
	assetCode: string;
	assetName: string;
	assetClass: "room" | "equipment";
	typeName: string;
	unitId: string;
	unit: string;
	floor: string;
	siteId: string;
	site: string;
}

const HEAD_SELECT = `SELECT wo.id, wo.code, wo.status, wo.kind, wo.scheduled_date AS scheduledDate,
	wo.attempt, wo.rework_count AS reworkCount, wo.extra_attempts AS extraAttempts,
	a.id AS assetId, a.code AS assetCode, a.name AS assetName, a.class AS assetClass, t.name AS typeName,
	a.unit_id AS unitId, u.name AS unit, f.name AS floor, f.site_id AS siteId, s.name AS site
	FROM work_orders wo
	JOIN assets a ON a.id = wo.asset_id
	JOIN asset_types t ON t.id = a.asset_type_id
	JOIN units u ON u.id = a.unit_id
	JOIN floors f ON f.id = u.floor_id
	JOIN sites s ON s.id = f.site_id`;

export async function loadHead(db: D1, id: string): Promise<OrderHead> {
	const row = await db
		.prepare(`${HEAD_SELECT} WHERE wo.id = ? AND wo.staged = 0`)
		.bind(id)
		.first<OrderHead>();
	if (!row) throw new ApiError(404, "not_found", "Orden no encontrada");
	return row;
}

/** ¿Alguno de sus roles de entrega cubre la sede o el servicio de la OD? */
export function canHandle(
	user: CurrentUser,
	head: Pick<OrderHead, "siteId" | "unitId">,
	roles = HANDOVER_ROLES,
) {
	return roles.some((role) =>
		canAccessScope(user.roles, role, { siteId: head.siteId, unitId: head.unitId }),
	);
}

export function assertHandle(user: CurrentUser, head: OrderHead, roles = HANDOVER_ROLES) {
	if (!canHandle(user, head, roles)) {
		throw new ApiError(
			403,
			"out_of_scope",
			"La orden está fuera de su alcance",
			"Pida al Administrador que le asigne esta sede o servicio.",
		);
	}
}

export interface SummaryReading {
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

export interface OrderSummary {
	head: OrderHead;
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
	readings: SummaryReading[];
	acceptance: { acceptedBy: string; justification: string; acceptedAt: string } | null;
	photos: { id: string; kind: string; attempt: number; sha256: string; capturedAt: string }[];
	rejections: { reason: string; receiverName: string | null; signedAt: string }[];
	addenda: { id: string; reason: string; body: string; signedBy: string; signedAt: string }[];
}

export async function loadSummary(db: D1, head: OrderHead): Promise<OrderSummary> {
	const [execution, checks, readings, acceptance, photos, rejections, addenda] = await db.batch([
		db
			.prepare(
				`SELECT us.full_name AS executedBy, e.captured_at AS capturedAt, e.notes, e.scan_method AS scanMethod
				FROM executions e JOIN users us ON us.id = e.executed_by
				WHERE e.work_order_id = ? ORDER BY e.attempt LIMIT 1`,
			)
			.bind(head.id),
		db
			.prepare(
				`SELECT a.code AS assetCode, a.name, ec.asset_id AS assetId, ec.stage, ec.physical_state AS physicalState,
				ec.functional_state AS functionalState, ec.maintenance_report AS maintenanceReport, ec.unfit,
				ec.captured_at AS capturedAt
				FROM equipment_checks ec JOIN assets a ON a.id = ec.asset_id
				WHERE ec.work_order_id = ? ORDER BY ec.captured_at, ec.id`,
			)
			.bind(head.id),
		db
			.prepare(
				`SELECT r.attempt, r.checkpoint_id AS checkpointId, cp.name AS checkpoint, cp.surface_category AS category,
				r.rlu, r.band, ts.version AS thresholdVersion, ts.pass_max AS passMax, ts.caution_max AS cautionMax,
				l.serial AS luminometer, sl.lot AS swabLot, us.full_name AS measuredBy, r.measured_at AS measuredAt
				FROM atp_readings r
				JOIN checkpoints cp ON cp.id = r.checkpoint_id
				JOIN threshold_sets ts ON ts.id = r.threshold_set_id
				JOIN luminometers l ON l.id = r.luminometer_id
				JOIN swab_lots sl ON sl.id = r.swab_lot_id
				JOIN users us ON us.id = r.measured_by
				WHERE r.work_order_id = ? ORDER BY r.attempt, cp.sort_order`,
			)
			.bind(head.id),
		db
			.prepare(
				`SELECT us.full_name AS acceptedBy, n.justification, n.accepted_at AS acceptedAt
				FROM nonconformity_acceptances n JOIN users us ON us.id = n.accepted_by
				WHERE n.work_order_id = ? ORDER BY n.accepted_at DESC LIMIT 1`,
			)
			.bind(head.id),
		db
			.prepare(
				`SELECT id, kind, attempt, sha256, captured_at AS capturedAt FROM evidence_photos
				WHERE work_order_id = ? ORDER BY captured_at, id`,
			)
			.bind(head.id),
		db
			.prepare(
				`SELECT rejection_reason AS reason, receiver_name AS receiverName, signed_at AS signedAt
				FROM handovers WHERE work_order_id = ? AND outcome = 'rejected' ORDER BY signed_at`,
			)
			.bind(head.id),
		db
			.prepare(
				`SELECT ad.id, ad.reason, ad.body, us.full_name AS signedBy, ad.signed_at AS signedAt
				FROM addenda ad JOIN users us ON us.id = ad.signed_by
				WHERE ad.work_order_id = ? ORDER BY ad.signed_at`,
			)
			.bind(head.id),
	]);
	// Último estado de cada equipo.
	const latest = new Map<string, OrderSummary["equipment"][number]>();
	for (const r of (checks?.results ?? []) as (Omit<OrderSummary["equipment"][number], "unfit"> & {
		assetId: string;
		unfit: number;
	})[]) {
		latest.set(r.assetId, {
			assetCode: r.assetCode,
			name: r.name,
			stage: r.stage,
			physicalState: r.physicalState,
			functionalState: r.functionalState,
			maintenanceReport: r.maintenanceReport,
			unfit: r.unfit === 1,
			capturedAt: r.capturedAt,
		});
	}
	const first = <T>(r: D1Result | undefined) => ((r?.results ?? [])[0] as T | undefined) ?? null;
	return {
		head,
		execution: first<OrderSummary["execution"]>(execution),
		equipment: [...latest.values()].sort((a, b) => a.assetCode.localeCompare(b.assetCode)),
		readings: (readings?.results ?? []) as SummaryReading[],
		acceptance: first<OrderSummary["acceptance"]>(acceptance),
		photos: (photos?.results ?? []) as OrderSummary["photos"],
		rejections: (rejections?.results ?? []) as OrderSummary["rejections"],
		addenda: (addenda?.results ?? []) as OrderSummary["addenda"],
	};
}

/** Lecturas del último intento medido: las que sustentan la entrega. */
export function lastAttemptReadings(readings: SummaryReading[]): SummaryReading[] {
	const last = readings.reduce((max, r) => Math.max(max, r.attempt), 0);
	return readings.filter((r) => r.attempt === last);
}
