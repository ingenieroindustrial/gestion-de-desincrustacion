import { type Projection, projectOrder } from "../../../shared/field/optimistic.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import type { OutboxEntry } from "../../offline/db.ts";

interface Base {
	status: WorkOrderStatus;
	attempt: number;
	reworkCount: number;
	extraAttempts: number;
	maxReworkAttempts: number;
	hasUnfitEquipment?: boolean;
}

/** Estado que verá la OD cuando el servidor reciba lo que espera en el teléfono. */
export function projected(base: Base, entries: ReadonlyArray<OutboxEntry>): Projection {
	return projectOrder(
		{
			status: base.status,
			attempt: base.attempt,
			reworkCount: base.reworkCount,
			maxReworkAttempts: base.maxReworkAttempts,
			extraAttemptsAuthorized: base.extraAttempts,
			hasUnfitEquipment: base.hasUnfitEquipment ?? false,
		},
		entries.filter((e) => e.state === "pending").map((e) => e.action),
	);
}
