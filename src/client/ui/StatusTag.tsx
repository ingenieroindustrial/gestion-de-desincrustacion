import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react";
import { cx } from "./cx.ts";

/** Resultado de una medición: siempre icono más texto, nunca solo color (§5.2). */
export function MeetsTag({ meets, solid = false }: { meets: boolean; solid?: boolean }) {
	const Icon = meets ? CheckCircleIcon : XCircleIcon;
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
				meets
					? solid
						? "border-ok bg-ok text-on-status"
						: "border-ok/40 bg-ok-wash text-ok"
					: solid
						? "border-fail bg-fail text-on-status"
						: "border-fail/40 bg-fail-wash text-fail-strong",
			)}
		>
			<Icon aria-hidden="true" weight={solid ? "fill" : "regular"} size={16} />
			{meets ? "Cumple" : "No cumple"}
		</span>
	);
}
