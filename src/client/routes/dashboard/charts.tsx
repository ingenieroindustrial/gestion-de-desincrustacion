import { CheckCircleIcon, ClockCountdownIcon, MinusIcon, XCircleIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { formatInteger, formatIsoDay, formatPercent } from "../../../shared/format.ts";
import { WORK_ORDER_STATUS_LABELS } from "../../../shared/work-order/states.ts";
import { weekLabel } from "../../ui/ControlChart.tsx";
import { cx } from "../../ui/cx.ts";
import { EmptyState } from "../../ui/Message.tsx";
import { step } from "../../ui/motion.tsx";
import type { DashboardData, DashboardSearch, FloorPlanData, FloorRoom } from "./api.ts";
import { workingDaysBetween } from "../../../shared/scheduling/cycle.ts";
import type { CycleProgress } from "../schedule/api.ts";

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
												to="/dashboard/detalle"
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
								className="grow-x block h-full rounded-r-xs bg-ink"
								style={{ width: `${(r.share / max) * 100}%`, ...step(i) }}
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
 * Lo realizado cada día hábil del ciclo, frente a la meta. Los días que faltan quedan con su
 * lugar vacío, para ver cuánto ciclo queda.
 */
export function CycleDays({ progress }: { progress: CycleProgress }) {
	const { cycle, today, goal } = progress;
	if (!cycle) return null;
	const byDate = new Map(progress.doneByDay.map((d) => [d.date, d.n]));
	const days = [
		...new Set([
			...workingDaysBetween(cycle.startsOn, cycle.endsOn, new Set(progress.holidays)),
			// Un sábado o festivo trabajado también cuenta.
			...progress.doneByDay.flatMap((d) =>
				d.n > 0 && d.date >= cycle.startsOn && d.date <= cycle.endsOn ? [d.date] : [],
			),
		]),
	].sort();
	const max = Math.max(goal, ...byDate.values()) * 1.1;
	const line = (goal / max) * 100;
	return (
		<figure className="flex w-full min-w-0 flex-col gap-2">
			<div className="relative">
				<ol className="flex h-36 items-end gap-1 md:h-48" aria-label="Realizadas por día">
					{days.map((date, i) => {
						const n = byDate.get(date) ?? 0;
						const future = date > today;
						const text = future
							? `${formatIsoDay(date)}: por venir`
							: `${formatIsoDay(date)}: ${formatInteger(n)} realizadas, ${n >= goal ? "cumple la meta" : `meta ${formatInteger(goal)}`}`;
						return (
							<li
								key={date}
								title={text}
								className={cx(
									"flex h-full min-w-0 flex-1 flex-col justify-end border-b",
									date === today ? "border-b-2 border-ink bg-highlight/50" : "border-control/50",
								)}
							>
								<span className="sr-only">{text}</span>
								{n > 0 && (
									<span
										aria-hidden="true"
										className="grow-y block rounded-t-xs bg-brand"
										style={{ height: `${(n / max) * 100}%`, ...step(i) }}
									/>
								)}
							</li>
						);
					})}
				</ol>
				<span
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink"
					style={{ bottom: `${line}%` }}
				/>
			</div>
			<div
				aria-hidden="true"
				className="flex justify-between font-mono text-2xs text-graphite tabular"
			>
				<span>{formatIsoDay(cycle.startsOn)}</span>
				<span>{formatIsoDay(cycle.endsOn)}</span>
			</div>
			<figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-graphite">
				<Key className="border-brand bg-brand">Realizadas por día</Key>
				<span className="flex items-center gap-1.5">
					<span aria-hidden="true" className="w-4 border-t border-dashed border-ink" />
					Meta: {formatInteger(goal)} al día
				</span>
				<span>Hoy va resaltado.</span>
			</figcaption>
		</figure>
	);
}

function Key({ className, children }: { className: string; children: React.ReactNode }) {
	return (
		<span className="flex items-center gap-1.5">
			<span aria-hidden="true" className={cx("size-3 rounded-xs border", className)} />
			{children}
		</span>
	);
}

const ATP_TAG: Record<
	NonNullable<FloorRoom["atp"]>,
	{ label: string; Icon: typeof CheckCircleIcon; className: string }
> = {
	pass: {
		label: "Cumple",
		Icon: CheckCircleIcon,
		className: "border-ok/50 bg-ok-wash text-ok",
	},
	fail: {
		label: "No cumple",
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
	if (room.atp) return ATP_TAG[room.atp];
	if (!room.status)
		return {
			label: "Sin orden",
			Icon: MinusIcon,
			className: "border-dashed border-rule text-graphite",
		};
	if (room.status !== "scheduled")
		return {
			label: WORK_ORDER_STATUS_LABELS[room.status],
			Icon: CheckCircleIcon,
			className: "border-ok/50 bg-ok-wash text-ok",
		};
	return {
		label: WORK_ORDER_STATUS_LABELS[room.status],
		Icon: MinusIcon,
		className: "border-rule bg-paper text-graphite",
	};
}

/**
 * Plano esquemático en vivo (§4.7): pisos y servicios generados del catálogo; cada
 * área con su último estado o su última ATP, siempre con icono y texto.
 */
export function FloorPlan({ data }: { data: FloorPlanData }) {
	if (data.floors.length === 0)
		return (
			<EmptyState title="Sin áreas en el catálogo">
				Registra las áreas de la sede en Catálogo para ver el plano.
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
					<h3 className="text-sm font-semibold">{floor.name}</h3>
					<div className="flex flex-col gap-3">
						{floor.units.map((unit) => (
							<div key={unit.id} className="flex flex-col gap-1.5">
								<p className="eyebrow">
									{unit.name} · {unit.rooms.length} {unit.rooms.length === 1 ? "área" : "áreas"}
								</p>
								<ul className="flex flex-wrap gap-1.5">
									{unit.rooms.map((room) => {
										const state = roomState(room);
										const label = `${room.name}: ${state.label}${room.orderCode ? ` · ${room.orderCode}` : ""}${room.isolation ? " · aislamiento" : ""}`;
										const body = (
											<>
												<state.Icon aria-hidden size={14} weight="bold" />
												<span className="font-mono font-semibold tabular">
													{room.code.replace(/^HAB-/, "").replace(/-[A-Z][A-Z0-9_]*$/, "")}
												</span>
												<span className="truncate text-2xs">{state.label}</span>
											</>
										);
										const className = cx(
											"flex min-h-9 min-w-28 items-center gap-1 rounded-sm border px-2 text-xs no-underline",
											room.isolation && "outline-2 outline-offset-1 outline-dashed outline-caution",
											state.className,
										);
										return (
											<li key={room.assetId}>
												{room.orderId ? (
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
				<span>Cada área muestra su última orden.</span>
				<span>Primero se avisa si está vencida; luego, el resultado de la luminometría.</span>
				<span>Borde punteado ámbar: aislamiento.</span>
			</p>
		</div>
	);
}
