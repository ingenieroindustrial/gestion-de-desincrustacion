import type { RoundState } from "../../shared/round/schemas.ts";

/**
 * Estado de la ronda de una orden, a partir de sus firmas. `order` es el alias de `work_orders`; la
 * ronda va como `rd`. Con entrega y recibido la orden se cierra y queda por revisar; solo cuenta como
 * firmada con las tres (ADR 0050).
 */
const REVIEWED = `EXISTS (SELECT 1 FROM round_signatures sg
	WHERE sg.round_id = rd.id AND sg.role = 'reviewed' AND sg.voided_at IS NULL)`;

export const roundStateSql = (order: string) =>
	`CASE WHEN rd.id IS NULL THEN 'none' WHEN ${order}.status <> 'closed' THEN 'draft'
	WHEN ${REVIEWED} THEN 'signed' ELSE 'review' END`;

export const roundStateFilter = (order: string): Record<RoundState, string> => ({
	none: "rd.id IS NULL",
	draft: `rd.id IS NOT NULL AND ${order}.status <> 'closed'`,
	review: `rd.id IS NOT NULL AND ${order}.status = 'closed' AND NOT ${REVIEWED}`,
	signed: `rd.id IS NOT NULL AND ${order}.status = 'closed' AND ${REVIEWED}`,
});
