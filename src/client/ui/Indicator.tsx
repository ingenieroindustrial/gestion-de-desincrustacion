import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon } from "@phosphor-icons/react";
import { formatPercent, formatPointDelta } from "../../shared/format.ts";
import { cx } from "./cx.ts";
import { Sparkline } from "./Sparkline.tsx";

/**
 * Componente firma §5.5.6: cifra, meta, variación y mini tendencia. Sin
 * iconos en círculos de color. La variación dice si mejora, no solo si sube.
 * Sin datos en el periodo se dice así, en vez de mostrar un 0 engañoso.
 */
export function Indicator({
	label,
	value,
	target,
	previous,
	trend,
	higherIsBetter = true,
	targetIsExample = false,
	detail,
}: {
	label: string;
	value: number | null;
	target: number | null;
	previous: number | null;
	trend: ReadonlyArray<number | null>;
	higherIsBetter?: boolean;
	targetIsExample?: boolean;
	/** Base del cálculo, p. ej. «412 de 455». */
	detail?: string | undefined;
}) {
	const change = value !== null && previous !== null ? value - previous : null;
	const improving = change !== null && (higherIsBetter ? change > 0 : change < 0);
	const meetsTarget =
		value === null || target === null ? null : higherIsBetter ? value >= target : value <= target;
	const Arrow =
		change === null || change === 0
			? ArrowRightIcon
			: change > 0
				? ArrowUpRightIcon
				: ArrowDownRightIcon;
	const series = trend.filter((v): v is number => v !== null);

	return (
		<section className="flex flex-col gap-2 border-t border-ink pt-3" aria-label={label}>
			<h3 className="eyebrow">{label}</h3>
			<div className="flex items-baseline justify-between gap-3">
				<data
					value={value ?? ""}
					className={cx(
						"font-mono text-2xl font-semibold whitespace-nowrap tabular xl:text-3xl",
						value === null && "text-control",
					)}
				>
					{value === null ? "Sin datos" : formatPercent(value)}
				</data>
				{change !== null && (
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
				)}
			</div>
			{series.length > 1 && (
				<Sparkline
					values={series}
					{...(target === null ? {} : { threshold: target })}
					log={false}
					height={36}
					fluid
					label={`Tendencia de ${label}`}
				/>
			)}
			<p className="flex flex-wrap items-baseline gap-x-1.5 text-xs">
				{target === null ? (
					<span className="text-graphite">Sin meta configurada</span>
				) : (
					<>
						<span className="text-graphite">{targetIsExample ? "Meta de ejemplo" : "Meta"}</span>
						<span
							className={cx(
								"font-mono font-semibold whitespace-nowrap tabular",
								meetsTarget === null ? "text-graphite" : meetsTarget ? "text-ok" : "text-fail",
							)}
						>
							{formatPercent(target, 0)}
						</span>
						{meetsTarget !== null && (
							<span className={cx("text-2xs", meetsTarget ? "text-ok" : "text-fail")}>
								{meetsTarget ? "· cumple" : "· no cumple"}
							</span>
						)}
					</>
				)}
			</p>
			{detail && <p className="font-mono text-2xs text-graphite tabular">{detail}</p>}
		</section>
	);
}
