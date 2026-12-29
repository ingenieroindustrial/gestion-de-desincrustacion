import type { RoundState } from "../../shared/round/schemas.ts";
import {
	MagnifyingGlassIcon,
	NotePencilIcon,
	SealCheckIcon,
	SignatureIcon,
} from "@phosphor-icons/react";
import { cx } from "./cx.ts";

/** Estado de la ronda de una orden: sin llenar, guardada (con cuántas firmas), por revisar o firmada. */
export function RoundBadge({ round, signatures }: { round: RoundState; signatures: number }) {
	const [Icon, text, tone] =
		round === "signed"
			? [SealCheckIcon, "Ronda firmada", "text-ok"]
			: round === "review"
				? [MagnifyingGlassIcon, "Ronda por revisar", "text-caution"]
				: round === "draft"
					? [
							SignatureIcon,
							signatures > 0 ? `Ronda con ${signatures} de 3 firmas` : "Ronda sin firmar",
							"text-brand",
						]
					: [NotePencilIcon, "Ronda sin llenar", "text-caution"];
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap",
				tone as string,
			)}
		>
			<Icon aria-hidden="true" size={15} />
			{text}
		</span>
	);
}
