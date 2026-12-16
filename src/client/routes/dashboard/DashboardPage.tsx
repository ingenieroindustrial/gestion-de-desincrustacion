import { MonitorIcon } from "@phosphor-icons/react";
import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { formatDate, formatInteger, formatPercent, formatTime } from "../../../shared/format.ts";
import type { PChartResult } from "../../../shared/kpi/p-chart.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { ControlChart, weekLabel } from "../../ui/ControlChart.tsx";
import { cx } from "../../ui/cx.ts";
import { Indicator } from "../../ui/Indicator.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { PageHeader } from "../common/PageHeader.tsx";

interface DashboardData {
	period: {
		weekCount: number;
		from: string;
		to: string;
		previousFrom: string;
		previousTo: string;
		weeks: string[];
	};
	filters: {
		siteId: string | null;
		unitId: string | null;
		sites: { id: string; name: string }[];
		units: { id: string; name: string; siteId: string }[];
	};
	indicators: Array<{
		key: string;
		label: string;
		higherIsBetter: boolean;
		value: number | null;
		previous: number | null;
		numerator: number;
		denominator: number;
		trend: Array<number | null>;
		target: number | null;
		targetIsExample: boolean;
	}>;
	pChart: PChartResult;
	heatmap: Array<{
		unitId: string;
		unit: string;
		site: string;
		cells: Array<{ p: number | null; n: number }>;
	}>;
	hotspots: Array<{
		checkpointId: string;
		checkpoint: string;
		assetType: string;
		fails: number;
		n: number;
		failRate: number;
	}>;
	hotspotMinReadings: number;
	overdue: { total: number; buckets: Record<"0-24h" | "1-3d" | ">3d", number> };
}

type Weeks = "4" | "8" | "13" | "26";
const PERIODS: ReadonlyArray<{ value: Weeks; label: string }> = [
	{ value: "4", label: "4 sem" },
	{ value: "8", label: "8 sem" },
	{ value: "13", label: "13 sem" },
	{ value: "26", label: "26 sem" },
];

/** Refresco cada 30 s mientras no exista el tiempo real (§6). */
const REFRESH_MS = 30_000;

const dashboardQuery = (weeks: Weeks, siteId: string, unitId: string) =>
	queryOptions({
		queryKey: ["dashboard", weeks, siteId, unitId],
		queryFn: () => {
			const params = new URLSearchParams({ weeks });
			if (siteId) params.set("siteId", siteId);
			if (unitId) params.set("unitId", unitId);
			return api<DashboardData>(`/dashboard?${params}`);
		},
		refetchInterval: REFRESH_MS,
		placeholderData: keepPreviousData,
	});

const selectClass =
	"min-h-9 rounded-sm border border-control bg-paper-raised px-2 text-sm text-ink focus-visible:outline-none";

function Select({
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

/** «Sala de situación»: tema nocturno para pantallas grandes en la pared. */
function useSituationRoom() {
	const [on, setOn] = useState(() => document.documentElement.dataset.theme === "night");
	useEffect(() => {
		if (on) document.documentElement.dataset.theme = "night";
		else delete document.documentElement.dataset.theme;
	}, [on]);
	useEffect(() => () => void delete document.documentElement.dataset.theme, []);
	return [on, setOn] as const;
}

function Panel({
	title,
	note,
	children,
	className,
}: {
	title: string;
	note?: string;
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<section
			className={cx("flex min-w-0 flex-col gap-3 border-t border-ink pt-3", className)}
			aria-label={title}
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 className="text-base font-semibold">{title}</h2>
				{note && <p className="text-xs text-graphite">{note}</p>}
			</div>
			{children}
		</section>
	);
}

function Overdue({ data }: { data: DashboardData["overdue"] }) {
	const rows: Array<[keyof DashboardData["overdue"]["buckets"], string]> = [
		["0-24h", "Hasta 24 h"],
		["1-3d", "1 a 3 días"],
		[">3d", "Más de 3 días"],
	];
	const max = Math.max(1, ...Object.values(data.buckets));
	return (
		<section
			className="flex flex-col gap-2 border-t border-ink pt-3"
			aria-label="Vencidas abiertas"
		>
			<h3 className="eyebrow">Vencidas abiertas</h3>
			<data value={data.total} className="font-mono text-2xl font-semibold tabular xl:text-3xl">
				{formatInteger(data.total)}
			</data>
			<dl className="flex flex-col gap-1.5">
				{rows.map(([key, label]) => (
					<div key={key} className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-2 text-xs">
						<dt className="text-graphite">{label}</dt>
						<span className="h-2 bg-paper-sunk" aria-hidden="true">
							<span
								className={cx(
									"block h-full",
									key === ">3d" ? "bg-fail" : key === "1-3d" ? "bg-caution" : "bg-control",
								)}
								style={{ width: `${(data.buckets[key] / max) * 100}%` }}
							/>
						</span>
						<dd className="text-right font-mono font-semibold tabular">
							{formatInteger(data.buckets[key])}
						</dd>
					</div>
				))}
			</dl>
		</section>
	);
}

/** Intensidad según la no conformidad: más oscuro es peor. Pasos discretos para leerlos de un vistazo. */
const HEAT_STEPS = [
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

function heatClass(p: number) {
	const miss = 1 - p;
	return (HEAT_STEPS.find((s) => miss <= s.max) ?? HEAT_STEPS[HEAT_STEPS.length - 1])?.className;
}

function Heatmap({ data, weeks }: { data: DashboardData["heatmap"]; weeks: string[] }) {
	const labelEvery = weeks.length > 13 ? 2 : 1;
	return (
		<div
			className="overflow-x-auto"
			tabIndex={0}
			role="region"
			aria-label="Mapa de calor (desplazable)"
		>
			<table className="w-full border-separate border-spacing-0.5 text-xs">
				<caption className="sr-only">
					Conformidad ATP al primer intento por servicio y semana
				</caption>
				<thead>
					<tr>
						<th
							scope="col"
							className="sticky left-0 bg-paper pr-3 text-left font-semibold text-graphite"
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
								className="sticky left-0 bg-paper pr-3 text-left font-normal whitespace-nowrap"
							>
								<span className="font-semibold">{row.unit}</span>{" "}
								<span className="text-graphite">· {row.site.replace("Sede ", "")}</span>
							</th>
							{row.cells.map((cell, i) => (
								<td
									key={weeks[i]}
									className={cx(
										"h-8 rounded-xs text-center font-mono tabular",
										cell.p === null
											? "border border-dashed border-rule text-control"
											: heatClass(cell.p),
									)}
									title={
										cell.p === null
											? `Semana del ${weekLabel(weeks[i] as string)}: sin lecturas`
											: `Semana del ${weekLabel(weeks[i] as string)}: ${formatPercent(cell.p)} conforme (n = ${cell.n})`
									}
								>
									{cell.p === null ? "–" : Math.round(cell.p * 100)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
			<div
				className="mt-3 flex flex-wrap items-center gap-3 text-2xs text-graphite"
				aria-hidden="true"
			>
				<span>No conformidad al primer intento:</span>
				{["≤ 5 %", "≤ 10 %", "≤ 20 %", "≤ 30 %", "> 30 %"].map((label, i) => (
					<span key={label} className="flex items-center gap-1">
						<span className={cx("inline-block size-3 rounded-xs", HEAT_STEPS[i]?.className)} />
						{label}
					</span>
				))}
				<span>· Las cifras son el % conforme.</span>
			</div>
		</div>
	);
}

function Hotspots({ data, minReadings }: { data: DashboardData["hotspots"]; minReadings: number }) {
	if (data.length === 0)
		return (
			<EmptyState title="Sin puntos calientes en el periodo">
				Ningún punto de control reúne {minReadings} lecturas o más con no conformidades. Amplíe el
				periodo o quite filtros.
			</EmptyState>
		);
	const max = Math.max(...data.map((h) => h.failRate));
	return (
		<ol className="flex flex-col">
			{data.map((h, i) => (
				<li
					key={h.checkpointId}
					className="grid grid-cols-[1.5rem_1fr_auto] items-start gap-x-2 border-b border-rule py-1.5"
				>
					<span className="font-mono text-xs text-graphite tabular">{i + 1}</span>
					<span className="flex min-w-0 flex-col gap-1">
						<span className="truncate text-sm">
							<span className="font-semibold">{h.checkpoint}</span>
							<span className="text-graphite"> · {h.assetType}</span>
						</span>
						<span className="h-1.5 bg-paper-sunk" aria-hidden="true">
							<span
								className="block h-full bg-fail"
								style={{ width: `${(h.failRate / max) * 100}%` }}
							/>
						</span>
					</span>
					<span className="flex flex-col items-end">
						<span className="font-mono text-sm font-semibold tabular">
							{formatPercent(h.failRate)}
						</span>
						<span className="font-mono text-2xs text-graphite tabular">
							{h.fails} de {formatInteger(h.n)}
						</span>
					</span>
				</li>
			))}
		</ol>
	);
}

/** Tablero de control (§4.7), prototipo de la Fase 0 con datos semilla. */
export function DashboardPage() {
	const [weeks, setWeeks] = useState<Weeks>("13");
	const [siteId, setSiteId] = useState("");
	const [unitId, setUnitId] = useState("");
	const [night, setNight] = useSituationRoom();
	const { data, error, isPending, refetch, dataUpdatedAt, isFetching } = useQuery(
		dashboardQuery(weeks, siteId, unitId),
	);

	const firstPass = data?.indicators.find((i) => i.key === "atp_first_pass");
	const units = data?.filters.units.filter((u) => !siteId || u.siteId === siteId) ?? [];

	return (
		<div className="flex flex-col">
			<PageHeader
				title="Tablero"
				eyebrow="Control de desincrustación"
				actions={
					<Button
						variant={night ? "primary" : "secondary"}
						aria-pressed={night}
						onClick={() => setNight(!night)}
					>
						<MonitorIcon aria-hidden size={18} />
						Modo sala de situación
					</Button>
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
					<Segmented legend="Periodo" options={PERIODS} value={weeks} onChange={setWeeks} />
				</div>
				<Select
					label="Sede"
					value={siteId}
					all="Todas las sedes"
					options={data?.filters.sites ?? []}
					onChange={(v) => {
						setSiteId(v);
						setUnitId("");
					}}
				/>
				<Select
					label="Servicio"
					value={unitId}
					all="Todos los servicios"
					options={units}
					onChange={setUnitId}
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
					<h2 className="sr-only">Indicadores</h2>
					<div className="grid grid-cols-1 gap-x-6 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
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
								detail={
									ind.denominator
										? `${formatInteger(ind.numerator)} de ${formatInteger(ind.denominator)}`
										: undefined
								}
							/>
						))}
						<Overdue data={data.overdue} />
					</div>

					<div className="grid grid-cols-1 gap-x-8 gap-y-8 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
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
						<Panel
							title="Puntos calientes"
							note={`Top 10 por no conformidad · n ≥ ${data.hotspotMinReadings} lecturas`}
						>
							<Hotspots data={data.hotspots} minReadings={data.hotspotMinReadings} />
						</Panel>
					</div>

					<Panel title="Mapa de calor · servicio × semana" note="Conformidad ATP al primer intento">
						{data.heatmap.length === 0 ? (
							<EmptyState title="Sin lecturas en el periodo">
								No hay órdenes con luminometría para estos filtros.
							</EmptyState>
						) : (
							<Heatmap data={data.heatmap} weeks={data.period.weeks} />
						)}
					</Panel>

					<p className="text-xs text-graphite">
						Prototipo con datos semilla. En la Fase 4 cada cifra abre la lista de OD que la
						componen, y se suman cobertura, novedades, tiempos, biomédica, firmas pendientes y el
						plano por piso.
					</p>
				</div>
			)}
		</div>
	);
}
