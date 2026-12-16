/**
 * Mini serie en SVG sin librerías. Línea en tinta, último punto marcado y,
 * opcionalmente, una línea de referencia (límite conforme o meta).
 */
export function Sparkline({
	values,
	width = 120,
	height = 28,
	threshold,
	log = true,
	label,
	fluid = false,
}: {
	values: number[];
	width?: number;
	height?: number;
	threshold?: number;
	/** Escala logarítmica para RLU (§1.2); lineal para porcentajes. */
	log?: boolean;
	label?: string;
	/** Ocupa el ancho del contenedor (el trazo no se deforma). */
	fluid?: boolean;
}) {
	const scale = (v: number) => (log ? Math.log10(Math.max(v, 0) + 1) : v);
	const all =
		threshold === undefined ? values.map(scale) : [...values.map(scale), scale(threshold)];
	const min = Math.min(...all);
	const max = Math.max(...all);
	const span = max - min || 1;
	const pad = 3;
	const x = (i: number) => pad + (i * (width - pad * 2)) / Math.max(values.length - 1, 1);
	const y = (v: number) => height - pad - ((scale(v) - min) / span) * (height - pad * 2);
	const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
	const last = values.at(-1) ?? 0;

	return (
		<svg
			width={fluid ? "100%" : width}
			preserveAspectRatio={fluid ? "none" : undefined}
			height={height}
			viewBox={`0 0 ${width} ${height}`}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
			className="shrink-0 overflow-visible"
		>
			{threshold !== undefined && (
				<line
					x1={0}
					x2={width}
					y1={y(threshold)}
					y2={y(threshold)}
					className="stroke-graphite"
					strokeDasharray="2 3"
					strokeWidth={1}
					vectorEffect="non-scaling-stroke"
				/>
			)}
			<polyline
				points={points}
				fill="none"
				className="stroke-ink"
				strokeWidth={1.5}
				strokeLinejoin="round"
				vectorEffect="non-scaling-stroke"
			/>
			{!fluid && <circle cx={x(values.length - 1)} cy={y(last)} r={2.5} className="fill-brand" />}
		</svg>
	);
}
