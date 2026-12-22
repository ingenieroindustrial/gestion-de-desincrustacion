import {
	CheckCircleIcon,
	CircleDashedIcon,
	ClockIcon,
	LockSimpleIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { isOverdue, todayInBogota } from "../../shared/work-order/overdue.ts";
import { WORK_ORDER_STATUS_LABELS, type WorkOrderStatus } from "../../shared/work-order/states.ts";
import { cx } from "./cx.ts";

const STATES: Record<WorkOrderStatus, { className: string; Icon: typeof ClockIcon }> = {
	scheduled: {
		className: "text-pending border-pending-bright/50 bg-pending-wash",
		Icon: ClockIcon,
	},
	done: { className: "text-ok border-ok/40 bg-ok-wash", Icon: CheckCircleIcon },
	closed: { className: "text-on-status border-ok bg-ok", Icon: LockSimpleIcon },
	cancelled: { className: "text-graphite border-rule bg-paper", Icon: CircleDashedIcon },
};

/** Estado de una orden, con icono y texto: naranja pendiente, rojo vencida y verde realizada. Con la fecha, una pendiente atrasada dice «Vencida». */
export function OrderStateBadge({
	status,
	scheduledDate,
}: {
	status: WorkOrderStatus;
	scheduledDate?: string | undefined;
}) {
	const overdue = scheduledDate !== undefined && isOverdue(status, scheduledDate, todayInBogota());
	const { className, Icon } = overdue
		? { className: "text-fail-strong border-fail/40 bg-fail-wash", Icon: WarningIcon }
		: STATES[status];
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
				className,
			)}
		>
			<Icon aria-hidden="true" size={14} weight={overdue ? "fill" : "regular"} />
			{overdue ? "Vencida" : WORK_ORDER_STATUS_LABELS[status]}
		</span>
	);
}
