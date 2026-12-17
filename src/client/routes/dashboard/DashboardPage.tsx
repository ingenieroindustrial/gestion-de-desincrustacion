import { ArrowRightIcon, FileTextIcon, MonitorIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import {
	formatDate,
	formatInteger,
	formatPercent,
	formatRlu,
	formatTime,
} from "../../../shared/format.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { ControlChart } from "../../ui/ControlChart.tsx";
import { cx } from "../../ui/cx.ts";
import { Indicator } from "../../ui/Indicator.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import {
	type DashboardData,
	type DashboardSearch,
	dashboardQuery,
	floorPlanQuery,
	type PendingCount,
	rluQuery,
} from "./api.ts";
import { FloorPlan, Heatmap, IssuesPareto, RankedBars, RluDistribution } from "./charts.tsx";

type Weeks = "4" | "8" | "13" | "26";
const PERIODS: ReadonlyArray<{ value: Weeks; label: string }> = [
	{ value: "4", label: "4 sem" },
	{ value: "8", label: "8 sem" },
	{ value: "13", label: "13 sem" },
	{ value: "26", label: "26 sem" },
];

const selectClass =
	"min-h-9 max-w-56 rounded-sm border border-control bg-paper-raised px-2 text-sm text-ink focus-visible:outline-none";

function FilterSelect({
	label,
	value,
	onChange,
	options,
	all,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
	options: { id: string; name: string }[];
	all: string;
}) {
	return (
		<label className="flex flex-col gap-1.5">
			<span className="text-sm font-semibold">{label}</span>
			<select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
				<option value="">{all}</option>
				{options.map((o) => (
					<option key={o.id} value={o.id}>
						{o.name}
					</option>
				))}
			</select>
		</label>
	);
}

export function Panel({
	title,
	note,
	children,
	className,
	actions,
}: {
	title: string;
	note?: string | undefined;
	children: ReactNode;
	className?: string;
	actions?: ReactNode;
}) {
	return (
		<section
			className={cx("surface flex min-w-0 flex-col gap-3 p-4 md:p-5", className)}
			aria-label={title}
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 className="text-base font-semibold">{title}</h2>
				{note && <p className="text-xs text-graphite">{note}</p>}
				{actions}
			</div>
			{children}
		</section>
	);
}

/** Enlace «Ver órdenes» de cada cifra (profundización, §4.7). */
export function DrillLink({
	search,
	metric,
	label = "Ver órdenes",
	extra,
}: {
	search: DashboardSearch;
	metric: string;
	label?: string;
	extra?: { tramo?: "lt24h" | "d1to3" | "gt3d" };
}) {
	return (
		<Link
			to="/tablero/detalle"
			search={{ ...search, indicador: metric, ...extra }}
			className="inline-flex min-h-6 items-center gap-1 text-xs font-semibold"
		>
			{label}
			<ArrowRightIcon aria-hidden size={12} />
		</Link>
	);
}

function hours(h: number | null) {
	if (h === null) return "–";
	return h < 48 ? `${formatInteger(Math.round(h))} h` : `${formatInteger(Math.floor(h / 24))} d`;
}

function LiveCount({
	title,
	data,
	threshold,
	metric,
	search,
}: {
	title: string;
	data: PendingCount;
	threshold: string;
	metric?: string;
	search: DashboardSearch;
}) {
	return (
		<section className="surface flex flex-col gap-2 p-4" aria-label={title}>
			<h3 className="eyebrow">{title}</h3>
			<data value={data.n} className="font-mono text-2xl font-semibold tabular xl:text-3xl">
				{formatInteger(data.n)}
			</data>
			<p className="text-xs text-graphite">
				{data.n === 0 ? (
					"Ninguna abierta"
				) : (
					<>
						<span className={cx("font-semibold", data.overThreshold > 0 && "text-fail")}>
							{formatInteger(data.overThreshold)}
						</span>{" "}
						{threshold} · la más antigua lleva {hours(data.oldestHours)}
					</>
				)}
			</p>
			{metric && data.n > 0 && (
				<div className="mt-auto">
					<DrillLink search={search} metric={metric} />
				</div>
			)}
		</section>
	);
}

function Overdue({
	data,
	search,
}: {
	data: DashboardData["live"]["overdue"];
	search: DashboardSearch;
}) {
	const max = Math.max(1, ...data.buckets.map((b) => b.n));
	return (
		<section className="surface flex flex-col gap-2 p-4" aria-label="Vencidas abiertas">
			<h3 className="eyebrow">Vencidas abiertas</h3>
			<data value={data.total} className="font-mono text-2xl font-semibold tabular xl:text-3xl">
				{formatInteger(data.total)}
			</data>
			<dl className="flex flex-col gap-1.5">
				{data.buckets.map((b) => (
					<div
						key={b.key}
						className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-2 text-xs"
					>
						<dt>
							{b.n > 0 ? (
								<Link
									to="/tablero/detalle"
									search={{ ...search, indicador: "overdue", tramo: b.key }}
								>
									{b.label}
								</Link>
							) : (
								<span className="text-graphite">{b.label}</span>
							)}
						</dt>
						<span className="h-2 bg-paper-sunk" aria-hidden="true">
							<span
								className={cx(
									"block h-full",
									b.key === "gt3d" ? "bg-fail" : b.key === "d1to3" ? "bg-caution" : "bg-control",
								)}
								style={{ width: `${(b.n / max) * 100}%` }}
							/>
						</span>
						<dd className="text-right font-mono font-semibold tabular">{formatInteger(b.n)}</dd>
					</div>
				))}
			</dl>
		</section>
	);
}

function Coverage({
	data,
	search,
}: {
	data: DashboardData["live"]["coverage"];
	search: DashboardSearch;
}) {
	return (
		<Indicator
			label="Cobertura"
			value={data.value}
			previous={null}
			target={data.target}
			trend={[]}
			targetIsExample={data.targetIsExample}
			detail={`${formatInteger(data.covered)} de ${formatInteger(data.total)} activos al día`}
			action={
				data.total > data.covered ? (
					<DrillLink search={search} metric="coverage" label="Ver pendientes" />
				) : null
			}
		/>
	);
}

function FloorPlanPanel({ siteId }: { siteId: string | undefined }) {
	const plan = useQuery(floorPlanQuery(siteId));
	return (
		<Panel
			title={`Plano en vivo${plan.data?.site ? ` · ${plan.data.site.name}` : ""}`}
			note="Esquema generado del catálogo · se actualiza cada minuto"
		>
			{plan.isPending && <p className="text-sm text-graphite">Cargando plano…</p>}
			{plan.data && <FloorPlan data={plan.data} />}
		</Panel>
	);
}

function RluPanel({ search }: { search: DashboardSearch }) {
	const rlu = useQuery(rluQuery(search));
	return (
		<Panel
			title="Distribución de RLU por punto"
			note="12 puntos con más lecturas · cada modelo por separado"
		>
			{rlu.isPending && <p className="text-sm text-graphite">Calculando distribución…</p>}
			{rlu.data && <RluDistribution data={rlu.data.items} />}
		</Panel>
	);
}

/** Tablero de control (§4.7): indicadores con meta, variación y tendencia; cada cifra abre sus órdenes. */
export function DashboardPage({ search }: { search: DashboardSearch }) {
	const navigate = useNavigate();
	const setSearch = (patch: Partial<DashboardSearch>) =>
		navigate({
			to: "/tablero",
			search: (prev: DashboardSearch) => ({ ...prev, ...patch }),
			replace: true,
		});
	const { data, error, isPending, refetch, dataUpdatedAt, isFetching } = useQuery(
		dashboardQuery(search),
	);

	const firstPass = data?.indicators.find((i) => i.key === "atp_first_pass");
	const siteId = search.sede ?? data?.filters.siteId ?? undefined;
	const units = data?.filters.units.filter((u) => !siteId || u.siteId === siteId) ?? [];
	const crews = data?.filters.crews.filter((c) => !siteId || c.siteId === siteId) ?? [];
	const heat = data?.indicators.find((i) => i.key === data.filters.heat);

	return (
		<div className="flex flex-col">
			<PageHeader
				title="Tablero"
				eyebrow="Control de desincrustación"
				actions={
					<>
						<Link to="/informes" className={buttonClasses("secondary", "desk")}>
							<FileTextIcon aria-hidden size={18} />
							Informe mensual
						</Link>
						<Link to="/tablero/sala" search={search} className={buttonClasses("primary", "desk")}>
							<MonitorIcon aria-hidden size={18} />
							Abrir sala de situación
						</Link>
					</>
				}
			>
				{data && (
					<>
						Semanas del {formatDate(`${data.period.from}T12:00:00Z`)} al{" "}
						{formatDate(`${data.period.to}T12:00:00Z`)}, frente a las {data.period.weekCount}{" "}
						anteriores ·{" "}
						<span aria-live="polite">
							{isFetching ? "Actualizando…" : `Actualizado ${formatTime(new Date(dataUpdatedAt))}`}
						</span>
					</>
				)}
			</PageHeader>

			<div className="flex flex-wrap items-end gap-4 border-b border-rule px-4 py-3 md:px-8">
				<div className="w-full max-w-xs">
					<Segmented
						legend="Periodo"
						options={PERIODS}
						value={(search.semanas ?? "13") as Weeks}
						onChange={(v) => setSearch({ semanas: v })}
					/>
				</div>
				{(data?.filters.sites.length ?? 0) > 1 && (
					<FilterSelect
						label="Sede"
						value={search.sede ?? ""}
						all="Todas las sedes"
						options={data?.filters.sites ?? []}
						onChange={(v) =>
							setSearch({ sede: v || undefined, servicio: undefined, cuadrilla: undefined })
						}
					/>
				)}
				<FilterSelect
					label="Servicio"
					value={search.servicio ?? ""}
					all="Todos los servicios"
					options={units.map((u) => ({
						id: u.id,
						name: u.name === u.floor ? u.name : `${u.name} · ${u.floor}`,
					}))}
					onChange={(v) => setSearch({ servicio: v || undefined })}
				/>
				<FilterSelect
					label="Tipo de activo"
					value={search.tipo ?? ""}
					all="Todos los tipos"
					options={data?.filters.assetTypes ?? []}
					onChange={(v) => setSearch({ tipo: v || undefined })}
				/>
				<FilterSelect
					label="Cuadrilla"
					value={search.cuadrilla ?? ""}
					all="Todas las cuadrillas"
					options={crews}
					onChange={(v) => setSearch({ cuadrilla: v || undefined })}
				/>
			</div>

			{isPending && <p className="px-4 py-6 text-graphite md:px-8">Calculando indicadores…</p>}
			{error && !data && (
				<div className="p-4 md:px-8">
					<Message
						tone="fail"
						title="No se pudo cargar el tablero"
						action={
							<Button variant="secondary" onClick={() => refetch()}>
								Reintentar
							</Button>
						}
					>
						{error instanceof ApiProblem ? error.problem.detail : "Intente de nuevo."}
					</Message>
				</div>
			)}

			{data && (
				<div className="flex flex-col gap-8 px-4 py-6 md:px-8">
					{data.freshness.pendingBuckets > 0 && (
						<Message tone="caution" title="Hay cambios recientes por sumar">
							{formatInteger(data.freshness.pendingBuckets)} días por servicio aún no están en los
							indicadores. Se incluyen en el próximo recálculo, en menos de 15 minutos.
						</Message>
					)}

					<section aria-labelledby="indicadores" className="flex flex-col gap-3">
						<h2 id="indicadores" className="text-lg font-semibold">
							Indicadores del periodo
						</h2>
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
							{data.indicators.map((ind) => (
								<Indicator
									key={ind.key}
									label={ind.label}
									value={ind.value}
									previous={ind.previous}
									target={ind.target}
									trend={ind.trend}
									higherIsBetter={ind.higherIsBetter}
									targetIsExample={ind.targetIsExample}
									format={ind.unit === "average" ? "average" : "percent"}
									detail={
										ind.denominator
											? ind.unit === "average"
												? `${formatInteger(ind.denominator)} órdenes`
												: `${formatInteger(ind.numerator)} de ${formatInteger(ind.denominator)}`
											: undefined
									}
									action={ind.denominator ? <DrillLink search={search} metric={ind.key} /> : null}
								/>
							))}
							<Coverage data={data.live.coverage} search={search} />
						</div>
					</section>

					<section aria-labelledby="ahora" className="flex flex-col gap-3">
						<h2 id="ahora" className="text-lg font-semibold">
							Situación actual
						</h2>
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
							<Overdue data={data.live.overdue} search={search} />
							<LiveCount
								title="Firmas de entrega pendientes"
								data={data.live.signaturePending}
								threshold="pasan del plazo configurado"
								metric="signature_pending"
								search={search}
							/>
							<LiveCount
								title="Equipos no aptos abiertos"
								data={data.live.unfitOpen}
								threshold="pasan del plazo configurado"
								metric="unfit_open"
								search={search}
							/>
							<LiveCount
								title="Escaladas a Coordinación"
								data={data.live.escalated}
								threshold="esperan decisión"
								search={search}
							/>
							<section className="surface flex flex-col gap-2 p-4" aria-label="Tiempo de ciclo">
								<h3 className="eyebrow">Tiempo de ciclo</h3>
								<data
									value={data.live.cycleHours.median ?? ""}
									className="font-mono text-2xl font-semibold tabular xl:text-3xl"
								>
									{data.live.cycleHours.median === null
										? "Sin datos"
										: `${data.live.cycleHours.median.toLocaleString("es-CO", { maximumFractionDigits: 1 })} h`}
								</data>
								<p className="text-xs text-graphite">
									Mediana del registro de la ejecución al cierre con firma · P90{" "}
									<span className="font-mono tabular">
										{data.live.cycleHours.p90 === null
											? "–"
											: `${data.live.cycleHours.p90.toLocaleString("es-CO", { maximumFractionDigits: 1 })} h`}
									</span>{" "}
									· n {formatInteger(data.live.cycleHours.n)}
								</p>
								{data.live.cycleHours.n > 0 && (
									<div className="mt-auto">
										<DrillLink search={search} metric="cycle_hours" label="Ver las más lentas" />
									</div>
								)}
							</section>
						</div>
						<p className="text-xs text-graphite">
							No conformidades aceptadas por Coordinación en el periodo:{" "}
							<span className="font-mono font-semibold tabular">
								{formatInteger(data.live.acceptedNonconformities)}
							</span>
							.
						</p>
					</section>

					<div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
						<Panel
							title="Conformidad ATP al primer intento · gráfico de control p"
							note="Semanal, límites a 3 sigmas según el n de cada semana"
						>
							<ControlChart
								data={data.pChart}
								target={firstPass?.target}
								label="Gráfico de control p semanal"
							/>
							<p className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-graphite">
								<span>— p̄ línea central</span>
								<span>- - LCS / LCI límites de control</span>
								<span>··· meta{firstPass?.targetIsExample ? " de ejemplo" : ""}</span>
								<span>◆ semana fuera de control</span>
							</p>
						</Panel>
						<Panel title="RLU por modelo de luminómetro" note="Nunca se mezclan marcas ni modelos">
							{data.rluByModel.length === 0 ? (
								<EmptyState title="Sin lecturas en el periodo">
									No hay lecturas para estos filtros.
								</EmptyState>
							) : (
								<table className="w-full text-sm">
									<thead>
										<tr className="text-left text-2xs text-graphite">
											<th scope="col" className="pb-1 font-semibold">
												Modelo
											</th>
											<th scope="col" className="pb-1 text-right font-semibold">
												Mediana
											</th>
											<th scope="col" className="pb-1 text-right font-semibold">
												P90
											</th>
											<th scope="col" className="pb-1 text-right font-semibold">
												Lecturas
											</th>
										</tr>
									</thead>
									<tbody>
										{data.rluByModel.map((r) => (
											<tr key={r.model} className="border-t border-rule">
												<th scope="row" className="py-1.5 text-left font-semibold">
													{r.model}
												</th>
												<td className="py-1.5 text-right font-mono tabular">
													{formatRlu(r.median)}
												</td>
												<td className="py-1.5 text-right font-mono tabular">{formatRlu(r.p90)}</td>
												<td className="py-1.5 text-right font-mono text-graphite tabular">
													{formatInteger(r.n)}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							)}
						</Panel>
					</div>

					<Panel
						title="Mapa de calor · servicio × semana"
						actions={
							<label className="flex items-center gap-2 text-sm">
								<span className="font-semibold">Indicador</span>
								<select
									className={selectClass}
									value={data.filters.heat}
									onChange={(e) => setSearch({ calor: e.target.value })}
								>
									{data.filters.heatOptions.map((o) => (
										<option key={o.key} value={o.key}>
											{o.label}
										</option>
									))}
								</select>
							</label>
						}
					>
						{data.heatmap.length === 0 ? (
							<EmptyState title="Sin datos en el periodo">
								No hay órdenes para estos filtros.
							</EmptyState>
						) : (
							<Heatmap
								data={data.heatmap}
								weeks={data.period.weeks}
								metric={data.filters.heat}
								metricLabel={heat?.label ?? ""}
								higherIsBetter={heat?.higherIsBetter ?? true}
								search={search}
							/>
						)}
					</Panel>

					<div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
						<Panel title="Pareto de novedades" note="Órdenes no ejecutadas por motivo">
							<IssuesPareto data={data.issuesPareto} />
						</Panel>
						<Panel
							title="Puntos calientes"
							note={`Top 10 por no conformidad · n ≥ ${data.hotspotMinReadings} lecturas`}
						>
							<RankedBars
								rows={data.hotspots.map((h) => ({
									key: h.checkpointId,
									label: h.checkpoint,
									sub: h.assetType,
									share: h.failRate,
									value: formatPercent(h.failRate),
									base: `${h.fails} de ${formatInteger(h.n)}`,
								}))}
								empty={
									<EmptyState title="Sin puntos calientes en el periodo">
										Ningún punto de control reúne {data.hotspotMinReadings} lecturas o más con no
										conformidades. Amplíe el periodo o quite filtros.
									</EmptyState>
								}
							/>
						</Panel>
					</div>

					<RluPanel search={search} />
					<FloorPlanPanel siteId={siteId} />
				</div>
			)}
		</div>
	);
}
