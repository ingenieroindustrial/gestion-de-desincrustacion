import { CheckCircleIcon, WarningIcon, XCircleIcon } from "@phosphor-icons/react";
import { type Band, BAND_LABELS } from "../../shared/bands/evaluate.ts";
import { cx } from "./cx.ts";

const STYLES: Record<Band, { className: string; Icon: typeof CheckCircleIcon }> = {
	pass: { className: "bg-ok-wash text-ok border-ok/40", Icon: CheckCircleIcon },
	caution: { className: "bg-caution-wash text-caution border-caution/40", Icon: WarningIcon },
	fail: { className: "bg-fail-wash text-fail-strong border-fail/40", Icon: XCircleIcon },
};

/** Resultado de una lectura: siempre icono más texto, nunca solo color (§5.2). */
export function StatusTag({
	band,
	size = "md",
	solid = false,
}: {
	band: Band;
	size?: "md" | "lg";
	/** Relleno pleno para el resultado protagonista de una lectura. */
	solid?: boolean;
}) {
	const { className, Icon } = STYLES[band];
	return (
		<span
			className={cx(
				"inline-flex items-center rounded-xs border font-semibold",
				size === "lg" ? "gap-2 px-3 py-1.5 text-base" : "gap-1.5 px-2 py-0.5 text-xs",
				solid
					? {
							pass: "bg-ok text-on-status border-ok",
							caution: "bg-caution text-on-status border-caution",
							fail: "bg-fail text-on-status border-fail",
						}[band]
					: className,
			)}
		>
			<Icon aria-hidden="true" weight={solid ? "fill" : "regular"} size={size === "lg" ? 20 : 16} />
			{BAND_LABELS[band]}
		</span>
	);
}
