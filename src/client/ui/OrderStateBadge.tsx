import {
	ArrowsClockwiseIcon,
	CalendarBlankIcon,
	CheckIcon,
	CircleDashedIcon,
	FlaskIcon,
	HandshakeIcon,
	MinusCircleIcon,
	ProhibitIcon,
	SirenIcon,
	StethoscopeIcon,
	UserCircleIcon,
	WrenchIcon,
} from "@phosphor-icons/react";
import { WORK_ORDER_STATUS_LABELS, type WorkOrderStatus } from "../../shared/work-order/states.ts";
import { cx } from "./cx.ts";

type Tone = "neutral" | "active" | "attention" | "done" | "problem";

const STATES: Record<WorkOrderStatus, { tone: Tone; Icon: typeof CheckIcon }> = {
	scheduled: { tone: "neutral", Icon: CalendarBlankIcon },
	assigned: { tone: "neutral", Icon: UserCircleIcon },
	in_progress: { tone: "active", Icon: WrenchIcon },
	pending_atp: { tone: "attention", Icon: FlaskIcon },
	rework: { tone: "attention", Icon: ArrowsClockwiseIcon },
	escalated: { tone: "problem", Icon: SirenIcon },
	pending_biomed: { tone: "attention", Icon: StethoscopeIcon },
	unfit: { tone: "problem", Icon: ProhibitIcon },
	pending_handover: { tone: "attention", Icon: HandshakeIcon },
	closed: { tone: "done", Icon: CheckIcon },
	not_executed: { tone: "problem", Icon: MinusCircleIcon },
	cancelled: { tone: "neutral", Icon: CircleDashedIcon },
};

const TONES: Record<Tone, string> = {
	neutral: "text-graphite border-rule bg-paper",
	active: "text-ink border-brand bg-highlight",
	attention: "text-caution border-caution/40 bg-caution-wash",
	done: "text-ok border-ok/40 bg-ok-wash",
	problem: "text-fail-strong border-fail/40 bg-fail-wash",
};

/** Estado de una orden de desincrustación (OD), con icono y texto. */
export function OrderStateBadge({ status }: { status: WorkOrderStatus }) {
	const { tone, Icon } = STATES[status];
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1.5 rounded-xs border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
				TONES[tone],
			)}
		>
			<Icon aria-hidden="true" size={14} />
			{WORK_ORDER_STATUS_LABELS[status]}
		</span>
	);
}
