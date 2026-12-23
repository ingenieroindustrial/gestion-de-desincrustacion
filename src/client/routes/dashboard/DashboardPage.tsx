import { ArrowRightIcon, FileTextIcon, WarningIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { formatDate, formatInteger, formatPercent, formatTime } from "../../../shared/format.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { ControlChart } from "../../ui/ControlChart.tsx";
import { cx } from "../../ui/cx.ts";
import { Indicator } from "../../ui/Indicator.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { CountUp, ProgressRing, SkeletonList } from "../../ui/motion.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { rolesOf, useSession } from "../../auth/session.ts";
import { Select } from "../../ui/Select.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import type { CycleProgress } from "../schedule/api.ts";
import { cycleRange, paceOf, paceText } from "../schedule/cycle-text.ts";
import { TodayGoal } from "../schedule/CycleSummary.tsx";
import {
	type DashboardData,
	type DashboardSearch,
	dashboardQuery,
	floorPlanQuery,
	type PendingCount,
} from "./api.ts";
import { CycleDays, FloorPlan, Heatmap, RankedBars } from "./charts.tsx";

type Weeks = "4" | "8" | "13" | "26";
const PERIODS: ReadonlyArray<{ value: Weeks; label: string }> = [
	{ value: "4", label: "4 sem" },
	{ value: "8", label: "8 sem" },
	{ value: "13", label: "13 sem" },
	{ value: "26", label: "26 sem" },
];

const named = (list: readonly { id: string; name: string }[]) =>
	list.map((o) => ({ value: o.id, label: o.name }));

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
	extra?: { tramo?: "d1to3" | "d4to7" | "gt7d" };
}) {
	return (
		<Link
			to="/dashboard/detalle"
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

function Unsigned({ data, search }: { data: PendingCount; search: DashboardSearch }) {
	return (
		<section className="lift surface flex flex-col gap-2 p-4" aria-label="Rondas sin firmar">
			<h3 className="eyebrow">Rondas sin firmar</h3>
			<CountUp value={data.n} className="font-mono text-2xl font-semibold xl:text-3xl" />
			<p className="text-xs text-graphite">
				{data.n === 0 ? (
					"Todas las visitas realizadas tienen firma"
				) : (
					<>
						<span className={cx("font-semibold", data.overThreshold > 0 && "text-fail-strong")}>
							{formatInteger(data.overThreshold)}
						</span>{" "}
						pasan del plazo configurado · la más antigua lleva {hours(data.oldestHours)}
					</>
				)}
			</p>
			{data.n > 0 && (
				<div className="mt-auto">
					<DrillLink search={search} metric="signature_pending" />
				</div>
			)}
		</section>
	);
}

/** Avance del ciclo en curso: la primera respuesta del tablero. */
function CyclePanel({ progress }: { progress: CycleProgress | null }) {
	const pace = progress && paceOf(progress);
	if (!progress?.cycle || !pace)
		return (
			<Panel title="Ciclo de desincrustación">
				<EmptyState
					title="Aún no hay un ciclo abierto"
					action={
						<Link to="/programacion" className={buttonClasses("secondary")}>
							Ir a Programación
						</Link>
					}
				>
					Al abrirlo se ve aquí cuántas áreas se realizan cada día y cuántas faltan.
				</EmptyState>
			</Panel>
		);
	const { cycle } = progress;
	const { text, late } = paceText(pace, progress);
	return (
		<Panel
			title={`Ciclo del ${cycleRange(cycle)}`}
			actions={
				<Link to="/seguimiento" className="text-sm font-semibold">
					Abrir seguimiento
				</Link>
			}
		>
			<p
				className={cx("flex max-w-prose gap-1.5 text-sm", late && "font-semibold text-fail-strong")}
			>
				{late && (
					<WarningIcon aria-hidden="true" size={18} weight="fill" className="mt-0.5 shrink-0" />
				)}
				{text}
			</p>
			<div className="my-auto grid items-center gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
				<div className="flex flex-col items-center gap-5 max-md:flex-row">
					<ProgressRing
						value={cycle.total ? cycle.done / cycle.total : 0}
						size={132}
						stroke={12}
						label={`${formatInteger(cycle.done)} de ${formatInteger(cycle.total)} áreas realizadas en el ciclo`}
					>
						<span className="flex flex-col">
							<CountUp value={cycle.done} className="font-mono text-3xl font-semibold" />
							<span className="text-xs text-graphite">de {formatInteger(cycle.total)}</span>
						</span>
					</ProgressRing>
					{pace.state === "open" && (
						<div className="w-full min-w-0">
							<TodayGoal done={progress.doneToday} goal={progress.goal} />
						</div>
					)}
				</div>
				<CycleDays progress={progress} />
			</div>
		</Panel>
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
		<section className="surface flex flex-col gap-2 p-4" aria-label="Órdenes vencidas">
			<h3 className="eyebrow">Órdenes vencidas</h3>
			<CountUp value={data.total} className="font-mono text-2xl font-semibold xl:text-3xl" />
			<dl className="flex flex-col gap-1.5">
				{data.buckets.map((b) => (
					<div
						key={b.key}
						className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-2 text-xs"
					>
						<dt>
							{b.n > 0 ? (
								<Link
									to="/dashboard/detalle"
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
									"grow-x block h-full",
									b.key === "gt7d" ? "bg-fail" : b.key === "d4to7" ? "bg-caution" : "bg-control",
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
			label="Cobertura del ciclo"
			value={data.value}
			previous={null}
			target={data.target}
			trend={[]}
			targetIsExample={data.targetIsExample}
			detail={`${formatInteger(data.covered)} de ${formatInteger(data.total)} áreas visitadas`}
			action={
				data.total > data.covered ? (
					<DrillLink search={search} metric="coverage" label="Ver los que faltan" />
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

/** Tablero de control (§4.7): indicadores con meta, variación y tendencia; cada cifra abre sus órdenes. */
export function DashboardPage({ search }: { search: DashboardSearch }) {
	const navigate = useNavigate();
	const isAdmin = rolesOf(useSession()).includes("admin");
	const setSearch = (patch: Partial<DashboardSearch>) =>
		navigate({
			to: "/dashboard",
			search: (prev: DashboardSearch) => ({ ...prev, ...patch }),
			replace: true,
		});
	const { data, error, isPending, refetch, dataUpdatedAt, isFetching } = useQuery(
		dashboardQuery(search),
	);

	const firstPass = data?.indicators.find((i) => i.key === "atp_first_pass");
	const siteId = search.sede ?? data?.filters.siteId ?? undefined;
	const units = data?.filters.units.filter((u) => !siteId || u.siteId === siteId) ?? [];
	const heat = data?.indicators.find((i) => i.key === data.filters.heat);

	return (
		<div className="flex flex-col">
			<PageHeader
				guide="dashboard"
				title="Dashboard"
				eyebrow="Control de desincrustación"
				actions={
					isAdmin && (
						<Link to="/informes" className={buttonClasses("secondary", "desk")}>
							<FileTextIcon aria-hidden size={18} />
							Informe mensual
						</Link>
					)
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

			<div className="px-4 py-3 md:px-8">
				<div className="controls flex flex-wrap items-end gap-4">
					<div className="wide lg:w-80">
						<Segmented
							legend="Periodo"
							options={PERIODS}
							value={(search.semanas ?? "13") as Weeks}
							onChange={(v) => setSearch({ semanas: v })}
						/>
					</div>
					{data && (
						<Select
							className="lg:w-56"
							label="Sede"
							value={search.sede ?? ""}
							placeholder="Todas"
							options={named(data.filters.sites)}
							onChange={(e) =>
								setSearch({ sede: e.target.value || undefined, servicio: undefined })
							}
						/>
					)}
					<Select
						className="lg:w-56"
						label="Servicio"
						value={search.servicio ?? ""}
						placeholder="Todos"
						options={units.map((u) => ({
							value: u.id,
							label: u.name === u.floor ? u.name : `${u.name} · ${u.floor}`,
						}))}
						onChange={(e) => setSearch({ servicio: e.target.value || undefined })}
					/>
					<Select
						className="lg:w-56"
						label="Tipo de área"
						value={search.tipo ?? ""}
						placeholder="Todos"
						options={named(data?.filters.assetTypes ?? [])}
						onChange={(e) => setSearch({ tipo: e.target.value || undefined })}
					/>
				</div>
			</div>

			{isPending && (
				<div className="px-4 py-6 md:px-8">
					<SkeletonList label="Calculando indicadores…" />
				</div>
			)}
			{error && !data && (
				<div className="p-4 md:px-8">
					<Message
						tone="fail"
						title="No se pudo cargar el Dashboard"
						action={
							<Button variant="secondary" onClick={() => refetch()}>
								Reintentar
							</Button>
						}
					>
						{error instanceof ApiProblem ? error.problem.detail : "Intenta de nuevo."}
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

					<div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
						<CyclePanel progress={data.cycle} />
						<section
							aria-label="Situación actual"
							className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1"
						>
							<Overdue data={data.live.overdue} search={search} />
							<Unsigned data={data.live.unsigned} search={search} />
						</section>
					</div>

					<section aria-labelledby="indicadores" className="flex flex-col gap-3">
						<h2 id="indicadores" className="text-lg font-semibold">
							Indicadores del periodo
						</h2>
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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

					<div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
						<Panel
							title="Luminometría conforme a la primera, por semana"
							note="Gráfico de control p, límites a 3 sigmas"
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
						<Panel
							title="Superficies que más fallan"
							note={`Desde ${data.hotspotMinReadings} mediciones`}
						>
							<RankedBars
								rows={data.hotspots.map((h) => ({
									key: h.surface,
									label: h.surface,
									share: h.failRate,
									value: formatPercent(h.failRate),
									base: `${h.fails} de ${formatInteger(h.n)}`,
								}))}
								empty={
									<EmptyState title="Sin superficies críticas en el periodo">
										Ninguna superficie reúne {data.hotspotMinReadings} mediciones o más. Amplía el
										periodo o quita filtros.
									</EmptyState>
								}
							/>
						</Panel>
					</div>

					<Panel
						title="Servicio por semana"
						actions={
							<Select
								label="Indicador"
								className="w-full lg:w-64"
								value={data.filters.heat}
								options={data.filters.heatOptions.map((o) => ({ value: o.key, label: o.label }))}
								onChange={(e) => setSearch({ calor: e.target.value })}
							/>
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

					<FloorPlanPanel siteId={siteId} />
				</div>
			)}
		</div>
	);
}
