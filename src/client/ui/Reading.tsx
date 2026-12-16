import {
	type Band,
	evaluateReading,
	markerPosition,
	type ThresholdSet,
} from "../../shared/bands/evaluate.ts";
import { formatInteger } from "../../shared/format.ts";
import { cx } from "./cx.ts";
import { Sparkline } from "./Sparkline.tsx";
import { StatusTag } from "./StatusTag.tsx";

type Limits = Pick<ThresholdSet, "passMax" | "cautionMax">;

const BAND_FILL: Record<Band, string> = {
	pass: "bg-ok",
	caution: "bg-caution",
	fail: "bg-fail",
};

/**
 * Escala horizontal de bandas en escala logarítmica, con marcador. Las marcas
 * muestran los límites reales del juego de umbrales vigente.
 */
export function BandScale({
	value,
	limits,
	compact = false,
}: {
	value: number | null;
	limits: Limits;
	compact?: boolean;
}) {
	const passEnd = markerPosition(limits.passMax, limits);
	const cautionEnd =
		limits.cautionMax === null ? passEnd : markerPosition(limits.cautionMax, limits);
	const segments: Array<{ band: Band; from: number; to: number }> = [
		{ band: "pass", from: 0, to: passEnd },
		...(limits.cautionMax === null
			? []
			: [{ band: "caution" as const, from: passEnd, to: cautionEnd }]),
		{ band: "fail", from: cautionEnd, to: 1 },
	];
	const marker = value === null ? null : markerPosition(value, limits);
	const ticks = [limits.passMax, ...(limits.cautionMax === null ? [] : [limits.cautionMax])];

	return (
		<div className={cx("relative", compact ? "pt-3 pb-4" : "pt-5 pb-6")}>
			<div className="flex h-2 overflow-hidden rounded-xs" aria-hidden="true">
				{segments.map((s) => (
					<div
						key={s.band}
						className={cx(BAND_FILL[s.band], "h-full opacity-85")}
						style={{ width: `${(s.to - s.from) * 100}%` }}
					/>
				))}
			</div>
			{ticks.map((tick, index) => (
				<span
					key={tick}
					aria-hidden="true"
					className={cx(
						"absolute bottom-0 font-mono text-2xs text-graphite tabular",
						// Con dos límites, el primero se alinea a su izquierda y el segundo a su derecha para no chocar.
						ticks.length === 1
							? "-translate-x-1/2"
							: index === 0
								? "-translate-x-full pr-1"
								: "pl-1",
					)}
					style={{ left: `${markerPosition(tick, limits) * 100}%` }}
				>
					<span
						className="absolute top-[-0.6rem] h-1.5 w-px bg-graphite"
						style={
							index === 0 && ticks.length > 1
								? { right: 0 }
								: { left: ticks.length === 1 ? "50%" : 0 }
						}
					/>
					{formatInteger(tick)}
				</span>
			))}
			{marker !== null && (
				<span
					aria-hidden="true"
					className={cx(
						"absolute top-0 -translate-x-1/2 transition-[left] duration-(--duration-settle) ease-(--ease-settle)",
						compact ? "h-7" : "h-9",
					)}
					style={{ left: `${marker * 100}%` }}
				>
					<span className="absolute left-1/2 h-full w-0.5 -translate-x-1/2 bg-ink" />
					<span className="absolute top-0 left-1/2 size-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-ink" />
				</span>
			)}
		</div>
	);
}

/**
 * Componente firma §5.5.1: valor RLU grande en mono, escala de bandas,
 * resultado con icono y mini serie histórica del punto de control.
 */
export function Reading({
	value,
	limits,
	history = [],
	label,
	meta,
}: {
	value: number;
	limits: Limits;
	history?: number[];
	label: string;
	meta?: string;
}) {
	const band = evaluateReading(value, limits);
	return (
		<figure
			className="border-t border-ink pt-3"
			aria-label={`${label}: ${formatInteger(value)} RLU`}
		>
			<figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<span className="eyebrow">{label}</span>
				{meta && <span className="font-mono text-2xs text-graphite">{meta}</span>}
			</figcaption>
			<div className="mt-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
				<p className="flex items-baseline gap-2">
					<data
						key={value}
						value={value}
						className="font-mono text-display font-semibold tracking-tight motion-safe:animate-[settle_var(--duration-settle)_var(--ease-settle)]"
					>
						{formatInteger(value)}
					</data>
					<span className="font-mono text-lg text-graphite">RLU</span>
				</p>
				<StatusTag band={band} size="lg" solid />
			</div>
			<BandScale value={value} limits={limits} />
			{history.length > 1 && (
				<div className="flex items-center justify-between gap-4 border-t border-rule pt-2">
					<span className="text-xs text-graphite">Últimas {history.length} lecturas del punto</span>
					<Sparkline values={history} threshold={limits.passMax} width={160} height={32} />
				</div>
			)}
		</figure>
	);
}
