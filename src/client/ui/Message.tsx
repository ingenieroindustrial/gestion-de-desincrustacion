import { CheckCircleIcon, InfoIcon, WarningIcon, XCircleIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

type Tone = "info" | "ok" | "caution" | "fail";

const TONES: Record<Tone, { className: string; Icon: typeof InfoIcon; role: "status" | "alert" }> =
	{
		info: { className: "border-brand text-ink", Icon: InfoIcon, role: "status" },
		ok: { className: "border-ok text-ink", Icon: CheckCircleIcon, role: "status" },
		caution: { className: "border-caution text-ink", Icon: WarningIcon, role: "status" },
		fail: { className: "border-fail text-ink", Icon: XCircleIcon, role: "alert" },
	};

const ICON_COLOR: Record<Tone, string> = {
	info: "text-brand",
	ok: "text-ok",
	caution: "text-caution",
	fail: "text-fail",
};

/**
 * Mensaje en línea, junto a la acción que lo produjo (§5.6: nada de toasts
 * para todo). Filete de color a la izquierda.
 */
export function Message({
	tone = "info",
	title,
	children,
	action,
}: {
	tone?: Tone;
	title: string;
	children?: ReactNode;
	action?: ReactNode;
}) {
	const { className, Icon, role } = TONES[tone];
	return (
		<div
			role={role}
			className={cx(
				"flex gap-3 rounded-md border-l-4 bg-paper-raised/85 shadow-(--shadow-raised) py-3 pr-4 pl-3",
				className,
			)}
		>
			<Icon
				aria-hidden="true"
				size={20}
				weight="fill"
				className={cx("mt-0.5 shrink-0", ICON_COLOR[tone])}
			/>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<p className="font-semibold">{title}</p>
				{children && <div className="text-sm text-graphite">{children}</div>}
				{action && <div className="mt-2">{action}</div>}
			</div>
		</div>
	);
}

/** Estado vacío útil: qué significa y qué hacer (§5.8). */
export function EmptyState({
	title,
	children,
	action,
	art,
}: {
	title: string;
	children: ReactNode;
	action?: ReactNode;
	/** Ilustración decorativa sobre el título. */
	art?: ReactNode;
}) {
	return (
		<div className="flex flex-col items-start gap-2 border border-dashed border-control px-5 py-6">
			{art}
			<p className="font-semibold">{title}</p>
			<p className="max-w-prose text-sm text-graphite">{children}</p>
			{action && <div className="mt-2">{action}</div>}
		</div>
	);
}
