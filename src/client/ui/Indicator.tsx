import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon } from "@phosphor-icons/react";
import { formatPercent, formatPointDelta } from "../../shared/format.ts";
import { cx } from "./cx.ts";
import { Sparkline } from "./Sparkline.tsx";

/**
 * Componente firma §5.5.6: cifra, meta, variación y mini tendencia. Sin
 * iconos en círculos de color. La variación dice si mejora, no solo si sube.
 */
export function Indicator({
	label,
	value,
	target,
	previous,
	trend,
	higherIsBetter = true,
	targetIsExample = false,
}: {
	label: string;
	value: number;
	target: number;
	previous: number;
	trend: number[];
	higherIsBetter?: boolean;
	targetIsExample?: boolean;
}) {
	const change = value - previous;
	const improving = higherIsBetter ? change > 0 : change < 0;
	const meetsTarget = higherIsBetter ? value >= target : value <= target;
	const Arrow = change === 0 ? ArrowRightIcon : change > 0 ? ArrowUpRightIcon : ArrowDownRightIcon;

	return (
		<section className="flex flex-col gap-2 border-t border-ink pt-3" aria-label={label}>
			<h3 className="eyebrow">{label}</h3>
			<div className="flex items-baseline justify-between gap-3">
				<data
					value={value}
					className="font-mono text-2xl font-semibold whitespace-nowrap tabular xl:text-3xl"
				>
					{formatPercent(value)}
				</data>
				<p
					className={cx(
						"flex items-center gap-1 font-mono text-xs font-semibold whitespace-nowrap tabular",
						change === 0 ? "text-graphite" : improving ? "text-ok" : "text-fail",
					)}
				>
					<Arrow aria-hidden="true" size={14} />
					{formatPointDelta(change)}
					<span className="sr-only">
						frente al periodo anterior{" "}
						{improving ? "(mejora)" : change === 0 ? "(sin cambio)" : "(empeora)"}
					</span>
				</p>
			</div>
			<Sparkline
				values={trend}
				threshold={target}
				log={false}
				height={36}
				fluid
				label={`Tendencia de ${label}`}
			/>
			<p className="flex items-baseline gap-1.5 text-xs">
				<span className="text-graphite">{targetIsExample ? "Meta de ejemplo" : "Meta"}</span>
				<span
					className={cx(
						"font-mono font-semibold whitespace-nowrap tabular",
						meetsTarget ? "text-ok" : "text-fail",
					)}
				>
					{formatPercent(target, 0)}
				</span>
				<span className={cx("text-2xs", meetsTarget ? "text-ok" : "text-fail")}>
					{meetsTarget ? "· cumple" : "· no cumple"}
				</span>
			</p>
		</section>
	);
}
