import {
	CheckCircleIcon,
	ClockCountdownIcon,
	MinusIcon,
	ShieldWarningIcon,
	WarningIcon,
	XCircleIcon,
} from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { formatInteger, formatPercent, formatRlu } from "../../../shared/format.ts";
import { WORK_ORDER_STATUS_LABELS } from "../../../shared/work-order/states.ts";
import { useWidth, weekLabel } from "../../ui/ControlChart.tsx";
import { cx } from "../../ui/cx.ts";
import { EmptyState } from "../../ui/Message.tsx";
import type { DashboardData, DashboardSearch, FloorPlanData, FloorRoom, RluBox } from "./api.ts";

/** Intensidad según el incumplimiento: más oscuro es peor. Pasos discretos para leerlos de un vistazo. */
export const HEAT_STEPS = [
	{ max: 0.05, className: "bg-paper-sunk text-graphite" },
	{
		max: 0.1,
		className: "bg-[color-mix(in_oklab,var(--color-fail)_18%,var(--color-paper))] text-ink",
	},
	{
		max: 0.2,
		className: "bg-[color-mix(in_oklab,var(--color-fail)_40%,var(--color-paper))] text-ink",
	},
	{
		max: 0.3,
		// ≥ 4,5:1 en ambos temas: texto oscuro de día; de noche, fondo más intenso y texto del estado.
		className:
			"bg-[color-mix(in_oklab,var(--color-fail)_70%,var(--color-paper))] text-ink night:bg-[color-mix(in_oklab,var(--color-fail)_78%,var(--color-paper))] night:text-on-status",
	},
	{ max: Infinity, className: "bg-fail text-on-status" },
];

function heatClass(miss: number) {
	return (HEAT_STEPS.find((s) => miss <= s.max) ?? HEAT_STEPS[HEAT_STEPS.length - 1])?.className;
}

/** Mapa de calor servicio × semana. Cada celda abre las OD de ese servicio y semana. */
export function Heatmap({
	data,
	weeks,
	metric,
	metricLabel,
	higherIsBetter,
	search,
}: {
	data: DashboardData["heatmap"];
	weeks: string[];
	metric: string;
	metricLabel: string;
	higherIsBetter: boolean;
	search: DashboardSearch;
}) {
	const labelEvery = weeks.length > 13 ? 2 : 1;
	return (
		<div
			className="overflow-x-auto"
			tabIndex={0}
			role="region"
			aria-label="Mapa de calor (desplazable)"
		>
			<table className="w-full border-separate border-spacing-0.5 text-xs">
				<caption className="sr-only">{metricLabel} por servicio y semana</caption>
				<thead>
					<tr>
						<th
							scope="col"
							className="sticky left-0 bg-paper-raised pr-3 text-left font-semibold text-graphite"
						>
							Servicio
						</th>
						{weeks.map((w, i) => (
							<th key={w} scope="col" className="min-w-10 font-mono font-normal text-graphite">
								{i % labelEvery === 0 ? weekLabel(w) : ""}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{data.map((row) => (
						<tr key={row.unitId}>
							<th
								scope="row"
								className="sticky left-0 bg-paper-raised pr-3 text-left font-normal whitespace-nowrap"
							>
								<span className="font-semibold">{row.unit}</span>{" "}
								<span className="text-graphite">· {row.site.replace("Sede ", "")}</span>
							</th>
							{row.cells.map((cell, i) => {
								const week = weeks[i] as string;
								const title =
									cell.p === null
										? `Semana del ${weekLabel(week)}: sin datos`
										: `Semana del ${weekLabel(week)}: ${formatPercent(cell.p)} (n = ${cell.n}). Abrir órdenes`;
								return (
									<td key={week} className="h-8 p-0">
										{cell.p === null ? (
											<span
												className="flex h-8 items-center justify-center rounded-xs border border-dashed border-rule font-mono text-control"
												title={title}
											>
												–
											</span>
										) : (
											<Link
												to="/tablero/detalle"
												search={{
													...search,
													indicador: metric,
													servicio: row.unitId,
													semana: week,
												}}
												title={title}
												aria-label={`${row.unit}, ${title}`}
												className={cx(
													"flex h-8 items-center justify-center rounded-xs font-mono no-underline tabular hover:outline-2 hover:outline-ink",
													heatClass(higherIsBetter ? 1 - cell.p : cell.p),
												)}
											>
												{Math.round(cell.p * 100)}
											</Link>
										)}
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
			<div
				className="mt-3 flex flex-wrap items-center gap-3 text-2xs text-graphite"
				aria-hidden="true"
			>
				<span>{higherIsBetter ? "Incumplimiento" : "Valor"}:</span>
				{["≤ 5 %", "≤ 10 %", "≤ 20 %", "≤ 30 %", "> 30 %"].map((label, i) => (
					<span key={label} className="flex items-center gap-1">
						<span className={cx("inline-block size-3 rounded-xs", HEAT_STEPS[i]?.className)} />
						{label}
					</span>
				))}
				<span>· Las cifras son el % del indicador.</span>
			</div>
		</div>
	);
}

/** Barras horizontales ordenadas, con valor y base al lado (sin tortas, §5.6). */
export function RankedBars({
	rows,
	empty,
}: {
	rows: Array<{
		key: string;
		label: string;
		sub?: string;
		share: number;
		value: string;
		base: string;
	}>;
	empty: React.ReactNode;
}) {
	if (rows.length === 0) return <>{empty}</>;
	const max = Math.max(...rows.map((r) => r.share), 0.0001);
	return (
		<ol className="flex flex-col">
			{rows.map((r, i) => (
				<li
					key={r.key}
					className="grid grid-cols-[1.5rem_1fr_auto] items-start gap-x-2 border-b border-rule py-1.5"
				>
					<span className="font-mono text-xs text-graphite tabular">{i + 1}</span>
					<span className="flex min-w-0 flex-col gap-1">
						<span className="truncate text-sm">
							<span className="font-semibold">{r.label}</span>
							{r.sub && <span className="text-graphite"> · {r.sub}</span>}
						</span>
						<span className="h-1.5 rounded-r-xs bg-paper-sunk" aria-hidden="true">
							<span
								className="block h-full rounded-r-xs bg-ink"
								style={{ width: `${(r.share / max) * 100}%` }}
							/>
						</span>
					</span>
					<span className="flex flex-col items-end">
						<span className="font-mono text-sm font-semibold tabular">{r.value}</span>
						<span className="font-mono text-2xs text-graphite tabular">{r.base}</span>
					</span>
				</li>
			))}
		</ol>
	);
}

/**
 * Pareto de novedades: barras por motivo de mayor a menor y el acumulado como cifra,
 * no como segundo eje. Se marca el corte del 80 %.
 */
export function IssuesPareto({ data }: { data: DashboardData["issuesPareto"] }) {
	if (data.length === 0)
		return (
			<EmptyState title="Sin novedades en el periodo">
				Ninguna orden se reportó como no ejecutada con estos filtros.
			</EmptyState>
		);
	const max = Math.max(...data.map((d) => d.n));
	const cut = data.findIndex((d) => d.cumulative >= 0.8);
	return (
		<table className="w-full text-sm">
			<caption className="sr-only">Novedades por motivo, de mayor a menor, con acumulado</caption>
			<thead>
				<tr className="text-left text-2xs text-graphite">
					<th scope="col" className="pb-1 font-semibold">
						Motivo
					</th>
					<th scope="col" className="w-2/5 pb-1 font-semibold">
						<span className="sr-only">Barra</span>
					</th>
					<th scope="col" className="pb-1 text-right font-semibold">
						Novedades
					</th>
					<th scope="col" className="pb-1 text-right font-semibold">
						Acumulado
					</th>
				</tr>
			</thead>
			<tbody>
				{data.map((d, i) => (
					<tr
						key={d.code}
						className={cx("border-t border-rule", i === cut && "border-b-2 border-b-ink")}
					>
						<th scope="row" className="py-1.5 pr-2 text-left font-normal">
							{d.label}
						</th>
						<td className="py-1.5 pr-2" aria-hidden="true">
							<span className="block h-2 rounded-r-xs bg-paper-sunk">
								<span
									className={cx(
										"block h-full rounded-r-xs",
										i <= cut ? "bg-ink" : "bg-graphite/50",
									)}
									style={{ width: `${(d.n / max) * 100}%` }}
								/>
							</span>
						</td>
						<td className="py-1.5 text-right font-mono font-semibold tabular">
							{formatInteger(d.n)}
						</td>
						<td className="py-1.5 text-right font-mono text-graphite tabular">
							{formatPercent(d.cumulative, 0)}
						</td>
					</tr>
				))}
			</tbody>
			{cut >= 0 && (
				<tfoot>
					<tr>
						<td colSpan={4} className="pt-2 text-2xs text-graphite">
							La línea gruesa marca el corte del 80 %: {cut + 1} de {data.length} motivos explican
							la mayoría de las novedades.
						</td>
					</tr>
				</tfoot>
			)}
		</table>
	);
}

const SURFACE_LABELS: Record<string, string> = {
	near_patient: "Cerca del paciente",
	high_touch: "Alto contacto",
	environmental: "Ambiental",
};

/**
 * Distribución de RLU por punto y modelo en escala logarítmica (§4.7): caja P25–P75,
 * bigotes P10–P90, mediana y las bandas del modelo. Nunca mezcla marcas.
 */
export function RluDistribution({ data }: { data: RluBox[] }) {
	const [ref, width] = useWidth<HTMLDivElement>(640);
	if (data.length === 0)
		return (
			<EmptyState title="Sin lecturas en el periodo">
				No hay lecturas ATP para estos filtros.
			</EmptyState>
		);
	const labelW = Math.min(260, Math.max(150, width * 0.36));
	const m = { left: labelW, right: 16, top: 22, bottom: 26 };
	const rowH = 30;
	const height = m.top + m.bottom + rowH * data.length;
	const lo = 1;
	const hi = Math.max(1000, ...data.map((d) => d.max));
	const logLo = Math.log10(lo);
	const logHi = Math.log10(hi * 1.1);
	const x = (v: number) =>
		m.left + ((Math.log10(Math.max(lo, v)) - logLo) / (logHi - logLo)) * (width - m.left - m.right);
	const ticks = [1, 10, 100, 1000, 10000].filter((t) => t <= hi * 1.1);
	return (
		<div ref={ref} className="w-full">
			<svg
				width={width}
				height={height}
				role="img"
				aria-label="Distribución de RLU por punto de control y modelo de luminómetro, escala logarítmica"
				className="block"
			>
				{ticks.map((t) => (
					<g key={t}>
						<line
							x1={x(t)}
							x2={x(t)}
							y1={m.top - 6}
							y2={height - m.bottom}
							className="stroke-rule"
							strokeWidth={1}
						/>
						<text
							x={x(t)}
							y={height - m.bottom + 16}
							textAnchor="middle"
							className="fill-graphite font-mono text-[11px]"
						>
							{formatRlu(t)}
						</text>
					</g>
				))}
				<text x={m.left} y={12} className="fill-graphite text-[11px]">
					RLU (escala logarítmica)
				</text>
				{data.map((d, i) => {
					const cy = m.top + rowH * i + rowH / 2;
					const title = `${d.checkpoint} · ${d.model}: mediana ${formatRlu(d.p50)}, P25–P75 ${formatRlu(d.p25)}–${formatRlu(d.p75)}, P10–P90 ${formatRlu(d.p10)}–${formatRlu(d.p90)}, n = ${formatInteger(d.n)}${d.passMax ? `; conforme hasta ${formatRlu(d.passMax)}` : ""}`;
					return (
						<g key={`${d.checkpointId}-${d.model}`}>
							<title>{title}</title>
							<rect
								x={0}
								y={cy - rowH / 2}
								width={width}
								height={rowH}
								className="fill-transparent hover:fill-paper-sunk"
							/>
							<text x={0} y={cy} dy="-0.15em" className="fill-ink text-[12px] font-semibold">
								{d.checkpoint.length > 34 ? `${d.checkpoint.slice(0, 33)}…` : d.checkpoint}
							</text>
							<text x={0} y={cy} dy="1.05em" className="fill-graphite text-[10px]">
								{d.model} · {SURFACE_LABELS[d.surface] ?? d.surface} · n {formatInteger(d.n)}
							</text>
							{d.passMax !== null && (
								<line
									x1={x(d.passMax)}
									x2={x(d.passMax)}
									y1={cy - 11}
									y2={cy + 11}
									className="stroke-ok"
									strokeWidth={2}
								/>
							)}
							{d.cautionMax !== null && (
								<line
									x1={x(d.cautionMax)}
									x2={x(d.cautionMax)}
									y1={cy - 11}
									y2={cy + 11}
									className="stroke-caution"
									strokeWidth={2}
									strokeDasharray="3 2"
								/>
							)}
							<line
								x1={x(d.p10)}
								x2={x(d.p90)}
								y1={cy}
								y2={cy}
								className="stroke-graphite"
								strokeWidth={1.5}
							/>
							<rect
								x={x(d.p25)}
								y={cy - 6}
								width={Math.max(2, x(d.p75) - x(d.p25))}
								height={12}
								rx={2}
								className="fill-highlight stroke-ink"
								strokeWidth={1}
							/>
							<line
								x1={x(d.p50)}
								x2={x(d.p50)}
								y1={cy - 8}
								y2={cy + 8}
								className="stroke-ink"
								strokeWidth={2.5}
							/>
						</g>
					);
				})}
			</svg>
			<p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs text-graphite">
				<span>▭ P25–P75 · │ mediana · ─ P10–P90</span>
				<span className="text-ok">│ límite conforme del modelo</span>
				<span className="text-caution">┆ límite de precaución</span>
			</p>
		</div>
	);
}

const ATP_TAG: Record<
	NonNullable<FloorRoom["atp"]>,
	{ label: string; Icon: typeof CheckCircleIcon; className: string }
> = {
	pass: {
		label: "ATP conforme",
		Icon: CheckCircleIcon,
		className: "border-ok/50 bg-ok-wash text-ok",
	},
	caution: {
		label: "ATP en precaución",
		Icon: WarningIcon,
		className: "border-caution/50 bg-caution-wash text-caution",
	},
	fail: {
		label: "ATP no conforme",
		Icon: XCircleIcon,
		className: "border-fail/50 bg-fail-wash text-fail-strong",
	},
};

function roomState(room: FloorRoom) {
	if (room.overdue)
		return {
			label: "Vencida",
			Icon: ClockCountdownIcon,
			className: "border-fail bg-fail-wash text-fail-strong",
		};
	if (room.status === "unfit" || room.status === "escalated")
		return {
			label: WORK_ORDER_STATUS_LABELS[room.status],
			Icon: ShieldWarningIcon,
			className: "border-fail/60 bg-fail-wash text-fail-strong",
		};
	if (room.atp) return ATP_TAG[room.atp];
	if (!room.status)
		return {
			label: "Sin orden",
			Icon: MinusIcon,
			className: "border-dashed border-rule text-graphite",
		};
	return {
		label: WORK_ORDER_STATUS_LABELS[room.status],
		Icon: MinusIcon,
		className: "border-rule bg-paper text-graphite",
	};
}

/**
 * Plano esquemático en vivo (§4.7): pisos y servicios generados del catálogo; cada
 * habitación con su último estado o su última ATP, siempre con icono y texto.
 */
export function FloorPlan({ data, large = false }: { data: FloorPlanData; large?: boolean }) {
	if (data.floors.length === 0)
		return (
			<EmptyState title="Sin habitaciones en el catálogo">
				Registre las habitaciones de la sede en Catálogo para ver el plano.
			</EmptyState>
		);
	return (
		<div className="flex flex-col gap-4">
			{[...data.floors].reverse().map((floor) => (
				<section
					key={floor.level}
					aria-label={floor.name}
					className="grid grid-cols-1 gap-3 border-t border-rule pt-3 md:grid-cols-[10rem_1fr]"
				>
					<h3 className={cx("font-semibold", large ? "text-lg" : "text-sm")}>{floor.name}</h3>
					<div className="flex flex-col gap-3">
						{floor.units.map((unit) => (
							<div key={unit.id} className="flex flex-col gap-1.5">
								<p className="eyebrow">
									{unit.name} · {unit.rooms.length} habitaciones
								</p>
								<ul className="flex flex-wrap gap-1.5">
									{unit.rooms.map((room) => {
										const state = roomState(room);
										const label = `${room.name}: ${state.label}${room.orderCode ? ` · ${room.orderCode}` : ""}${room.isolation ? " · aislamiento" : ""}`;
										const body = (
											<>
												<state.Icon aria-hidden size={large ? 18 : 14} weight="bold" />
												<span className="font-mono font-semibold tabular">
													{room.code.replace(/^HAB-/, "").replace(/-[A-Z][A-Z0-9_]*$/, "")}
												</span>
												<span className={cx("truncate", large ? "text-sm" : "text-2xs")}>
													{state.label}
												</span>
											</>
										);
										const className = cx(
											"flex items-center gap-1 rounded-sm border no-underline",
											large
												? "min-h-12 min-w-36 px-2.5 text-base"
												: "min-h-9 min-w-28 px-2 text-xs",
											room.isolation && "outline-2 outline-offset-1 outline-dashed outline-caution",
											state.className,
										);
										return (
											<li key={room.assetId}>
												{room.orderId && !large ? (
													<Link
														to="/ordenes/$id"
														params={{ id: room.orderId }}
														className={className}
														title={label}
														aria-label={label}
													>
														{body}
													</Link>
												) : (
													<span className={className} title={label} aria-label={label} role="img">
														{body}
													</span>
												)}
											</li>
										);
									})}
								</ul>
							</div>
						))}
					</div>
				</section>
			))}
			<p className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-graphite">
				<span>Cada habitación muestra su última orden programada hasta hoy.</span>
				<span>Prioridad: vencida, no apta o escalada, resultado ATP, estado.</span>
				<span>Borde punteado ámbar: aislamiento.</span>
			</p>
		</div>
	);
}
