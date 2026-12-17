import { describe, expect, it } from "vite-plus/test";
import {
	ALLOWED_EVENTS,
	type TransitionContext,
	type WorkOrderEvent,
	transition,
} from "../../../src/shared/work-order/state-machine.ts";
import {
	WORK_ORDER_STATUSES,
	WORK_ORDER_STATUS_LABELS,
	type WorkOrderStatus,
} from "../../../src/shared/work-order/states.ts";

const ctx: TransitionContext = {
	hasUnfitEquipment: false,
	reworkCount: 0,
	maxReworkAttempts: 2,
	extraAttemptsAuthorized: 0,
};

const ok = (from: WorkOrderStatus, event: WorkOrderEvent, c: Partial<TransitionContext> = {}) => {
	const r = transition(from, event, { ...ctx, ...c });
	if (!r.ok) throw new Error(r.message);
	return r.to;
};

describe("máquina de estados de la OD: transiciones válidas (§3 + ADR 0022)", () => {
	const cases: Array<
		[WorkOrderStatus, WorkOrderEvent, Partial<TransitionContext>, WorkOrderStatus]
	> = [
		["scheduled", { type: "assign" }, {}, "assigned"],
		["scheduled", { type: "cancel", reason: "Servicio cerrado" }, {}, "cancelled"],
		["assigned", { type: "register_execution", scannedAssetMatches: true }, {}, "pending_atp"],
		["scheduled", { type: "register_execution", scannedAssetMatches: true }, {}, "pending_atp"],
		["scheduled", { type: "report_issue", reasonCode: "room_occupied" }, {}, "not_executed"],
		["assigned", { type: "reassign" }, {}, "assigned"],
		["assigned", { type: "cancel", reason: "Lote deshecho" }, {}, "cancelled"],
		["assigned", { type: "report_issue", reasonCode: "room_occupied" }, {}, "not_executed"],
		["not_executed", { type: "reschedule" }, {}, "scheduled"],
		["pending_atp", { type: "record_atp_result", allConforming: false }, {}, "rework"],
		["rework", { type: "finish_rework" }, {}, "pending_atp"],
		[
			"pending_atp",
			{ type: "record_atp_result", allConforming: false },
			{ reworkCount: 2 },
			"escalated",
		],
		["escalated", { type: "authorize_extra_attempt" }, {}, "rework"],
		[
			"escalated",
			{ type: "accept_nonconformity", justification: "Necesidad clínica de la cama" },
			{},
			"pending_handover",
		],
		[
			"pending_atp",
			{ type: "record_atp_result", allConforming: true },
			{ hasUnfitEquipment: true },
			"unfit",
		],
		[
			"pending_atp",
			{ type: "record_atp_result", allConforming: true },
			{ hasUnfitEquipment: false },
			"pending_handover",
		],
		[
			"escalated",
			{ type: "accept_nonconformity", justification: "Necesidad clínica de la cama" },
			{ hasUnfitEquipment: true },
			"unfit",
		],
		["unfit", { type: "reverify_equipment", allFit: true }, {}, "pending_handover"],
		["unfit", { type: "reverify_equipment", allFit: false }, {}, "unfit"],
		["pending_handover", { type: "sign_handover" }, {}, "closed"],
		[
			"pending_handover",
			{ type: "reject_handover", reason: "Persisten residuos en la baranda" },
			{},
			"rework",
		],
	];

	it.each(cases)("%s --%o--> %s", (from, event, c, expected) => {
		expect(ok(from, event, c)).toBe(expected);
	});

	it("marca el escalamiento al superar el máximo de reprocesos", () => {
		const r = transition(
			"pending_atp",
			{ type: "record_atp_result", allConforming: false },
			{ ...ctx, reworkCount: 2 },
		);
		expect(r).toEqual({ ok: true, to: "escalated", escalated: true });
	});

	it("un intento extra autorizado permite un reproceso más antes de escalar", () => {
		expect(
			ok(
				"pending_atp",
				{ type: "record_atp_result", allConforming: false },
				{ reworkCount: 2, extraAttemptsAuthorized: 1 },
			),
		).toBe("rework");
		expect(
			ok(
				"pending_atp",
				{ type: "record_atp_result", allConforming: false },
				{ reworkCount: 3, extraAttemptsAuthorized: 1 },
			),
		).toBe("escalated");
	});

	it("respeta un máximo de reprocesos configurado distinto", () => {
		expect(
			ok(
				"pending_atp",
				{ type: "record_atp_result", allConforming: false },
				{ maxReworkAttempts: 0 },
			),
		).toBe("escalated");
	});
});

describe("máquina de estados de la OD: rechazos", () => {
	it("bloquea cualquier cambio en una OD cerrada o cancelada", () => {
		for (const from of ["closed", "cancelled"] as const) {
			const r = transition(from, { type: "assign" }, ctx);
			expect(r).toMatchObject({ ok: false, code: "terminal_state" });
		}
	});

	it("no permite registrar la ejecución si el QR no corresponde al activo", () => {
		expect(
			transition("assigned", { type: "register_execution", scannedAssetMatches: false }, ctx),
		).toMatchObject({ ok: false, code: "asset_mismatch" });
	});

	it.each<[WorkOrderStatus, WorkOrderEvent]>([
		["scheduled", { type: "cancel", reason: "  " }],
		["assigned", { type: "cancel", reason: "" }],
		["assigned", { type: "report_issue", reasonCode: "" }],
		["escalated", { type: "accept_nonconformity", justification: "" }],
		["pending_handover", { type: "reject_handover", reason: " " }],
	])("exige motivo en %s / %o", (from, event) => {
		expect(transition(from, event, ctx)).toMatchObject({ ok: false, code: "reason_required" });
	});

	it("rechaza toda combinación de estado y evento fuera de la tabla", () => {
		const events: WorkOrderEvent[] = [
			{ type: "assign" },
			{ type: "reassign" },
			{ type: "cancel", reason: "x" },
			{ type: "register_execution", scannedAssetMatches: true },
			{ type: "report_issue", reasonCode: "x" },
			{ type: "reschedule" },
			{ type: "record_atp_result", allConforming: true },
			{ type: "finish_rework" },
			{ type: "authorize_extra_attempt" },
			{ type: "accept_nonconformity", justification: "x" },
			{ type: "reverify_equipment", allFit: true },
			{ type: "sign_handover" },
			{ type: "reject_handover", reason: "x" },
		];
		for (const from of WORK_ORDER_STATUSES) {
			for (const event of events) {
				const r = transition(from, event, ctx);
				const allowed = ALLOWED_EVENTS[from].includes(event.type);
				if (allowed) expect(r.ok, `${from} + ${event.type}`).toBe(true);
				else expect(r.ok, `${from} + ${event.type}`).toBe(false);
			}
		}
	});

	it("tiene etiqueta en español para cada estado", () => {
		for (const s of WORK_ORDER_STATUSES)
			expect(WORK_ORDER_STATUS_LABELS[s].length).toBeGreaterThan(0);
	});
});
