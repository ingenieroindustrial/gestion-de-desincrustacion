import { useLayoutEffect, useRef, useState } from "react";
import type { PChartResult } from "../../shared/kpi/p-chart.ts";
import { formatPercent } from "../../shared/format.ts";

/** Ancho real del contenedor, para dibujar el SVG sin deformar textos. */
export function useWidth<T extends HTMLElement>(fallback = 640) {
	const ref = useRef<T>(null);
	// Cero hasta medir: dibujada con el ancho de reserva, la gráfica desbordaba la página un instante.
	const [width, setWidth] = useState(() => (typeof ResizeObserver === "undefined" ? fallback : 0));
	useLayoutEffect(() => {
		const node = ref.current;
		if (!node || typeof ResizeObserver === "undefined") return;
		const fit = (value: number) => setWidth(Math.max(280, Math.round(value)));
		fit(node.getBoundingClientRect().width);
		const observer = new ResizeObserver(([entry]) => {
			if (entry) fit(entry.contentRect.width);
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	return [ref, width] as const;
}

/** «2026-11-30» → «30/11», sin pasar por zonas horarias. */
export function weekLabel(monday: string) {
	const [, m, d] = monday.split("-");
	return `${d}/${m}`;
}

/**
 * Gráfico de control p (§4.7): proporción semanal, línea central y límites
 * de 3 sigmas escalonados según el n de cada semana. Los puntos fuera de
 * control se marcan con forma y color, no solo con color.
 */
export function ControlChart({
	data,
	target,
	height: fixedHeight,
	label,
}: {
	data: PChartResult;
	target?: number | null | undefined;
	height?: number;
	label: string;
}) {
	const [ref, width] = useWidth<HTMLDivElement>();
	const height = fixedHeight ?? (width >= 640 ? 340 : 240);
	const points = data.points;
	const values = points.flatMap((p) => [p.p, p.ucl, p.lcl]).filter((v): v is number => v !== null);
	if (target != null) values.push(target);
	if (data.centerLine !== null) values.push(data.centerLine);
	const lo = Math.max(0, Math.floor((Math.min(...values, 1) - 0.02) * 20) / 20);
	const hi = Math.min(1, Math.ceil((Math.max(...values, 0) + 0.01) * 20) / 20);

	const m = { top: 12, right: 56, bottom: 28, left: 44 };
	const innerW = width - m.left - m.right;
	const innerH = height - m.top - m.bottom;
	const step = innerW / Math.max(points.length, 1);
	const x = (i: number) => m.left + step * (i + 0.5);
	const y = (v: number) => m.top + (1 - (v - lo) / (hi - lo || 1)) * innerH;
	const ticks = Array.from(
		{ length: Math.round((hi - lo) / 0.05) + 1 },
		(_, i) => lo + i * 0.05,
	).filter((_, i, all) => all.length <= 6 || i % 2 === 0);

	const stepped = (key: "ucl" | "lcl") =>
		points
			.map((p, i) =>
				p[key] === null
					? null
					: `M${(x(i) - step / 2).toFixed(1)},${y(p[key]).toFixed(1)}h${step.toFixed(1)}`,
			)
			.filter(Boolean)
			.join("");
	const line = points
		.map((p, i) => (p.p === null ? null : [x(i), y(p.p)]))
		.reduce<string>((path, pt, i, all) => {
			if (!pt) return path;
			const joined = i > 0 && all[i - 1] ? "L" : "M";
			return `${path}${joined}${pt[0]?.toFixed(1)},${pt[1]?.toFixed(1)}`;
		}, "");
	const labelEvery = Math.ceil(points.length / Math.max(1, Math.floor(innerW / 56)));
	const lastUcl = points.findLast((p) => p.ucl !== null);
	const lastLcl = points.findLast((p) => p.lcl !== null);
	const outCount = points.filter((p) => p.outOfControl).length;

	if (width === 0) return <div ref={ref} className="h-60 w-full" />;
	return (
		<div ref={ref} className="w-full">
			<svg
				width={width}
				height={height}
				role="img"
				aria-label={`${label}. Línea central ${data.centerLine === null ? "sin datos" : formatPercent(data.centerLine)}. ${outCount === 0 ? "Ninguna semana fuera de control." : `${outCount} semana(s) fuera de control.`}`}
				className="block overflow-visible"
			>
				{ticks.map((t) => (
					<g key={t}>
						<line
							x1={m.left}
							x2={width - m.right}
							y1={y(t)}
							y2={y(t)}
							className="stroke-rule"
							strokeWidth={1}
						/>
						<text
							x={m.left - 8}
							y={y(t)}
							dy="0.32em"
							textAnchor="end"
							className="fill-graphite font-mono text-[11px]"
						>
							{formatPercent(t, 0)}
						</text>
					</g>
				))}
				{target != null && (
					<g>
						<line
							x1={m.left}
							x2={width - m.right}
							y1={y(target)}
							y2={y(target)}
							className="stroke-brand"
							strokeWidth={1.5}
							strokeDasharray="2 4"
						/>
						<text
							x={width - m.right + 6}
							y={y(target)}
							dy="0.32em"
							className="fill-brand text-[11px] font-semibold"
						>
							Meta
						</text>
					</g>
				)}
				<path
					d={stepped("ucl")}
					className="stroke-graphite"
					strokeWidth={1.25}
					strokeDasharray="5 3"
					fill="none"
				/>
				<path
					d={stepped("lcl")}
					className="stroke-graphite"
					strokeWidth={1.25}
					strokeDasharray="5 3"
					fill="none"
				/>
				{data.centerLine !== null && (
					<g>
						<line
							x1={m.left}
							x2={width - m.right}
							y1={y(data.centerLine)}
							y2={y(data.centerLine)}
							className="stroke-ink"
							strokeWidth={1}
						/>
						<text
							x={width - m.right + 6}
							y={y(data.centerLine)}
							dy="0.32em"
							className="fill-ink text-[11px] font-semibold"
						>
							p̄
						</text>
					</g>
				)}
				{lastUcl?.ucl != null && (
					<text
						x={width - m.right + 6}
						y={y(lastUcl.ucl)}
						dy="0.32em"
						className="fill-graphite text-[11px]"
					>
						LCS
					</text>
				)}
				{lastLcl?.lcl != null && lastLcl.lcl > lo && (
					<text
						x={width - m.right + 6}
						y={y(lastLcl.lcl)}
						dy="0.32em"
						className="fill-graphite text-[11px]"
					>
						LCI
					</text>
				)}
				<path d={line} className="stroke-ink" strokeWidth={1.75} fill="none" />
				{points.map((p, i) =>
					p.p === null ? null : p.outOfControl ? (
						<rect
							key={p.label}
							x={x(i) - 5}
							y={y(p.p) - 5}
							width={10}
							height={10}
							transform={`rotate(45 ${x(i)} ${y(p.p)})`}
							className="fill-fail stroke-paper"
							strokeWidth={1.5}
						>
							<title>{`Semana del ${weekLabel(p.label)}: ${formatPercent(p.p)} (n = ${p.n}), fuera de control`}</title>
						</rect>
					) : (
						<circle
							key={p.label}
							cx={x(i)}
							cy={y(p.p)}
							r={3.5}
							className="fill-paper stroke-ink"
							strokeWidth={1.75}
						>
							<title>{`Semana del ${weekLabel(p.label)}: ${formatPercent(p.p)} (n = ${p.n})`}</title>
						</circle>
					),
				)}
				{points.map((p, i) =>
					(i % labelEvery === 0 && points.length - 1 - i >= labelEvery / 2) ||
					i === points.length - 1 ? (
						<text
							key={p.label}
							x={x(i)}
							y={height - 8}
							textAnchor="middle"
							className="fill-graphite font-mono text-[11px]"
						>
							{weekLabel(p.label)}
						</text>
					) : null,
				)}
			</svg>
		</div>
	);
}
