import { ArrowsOutIcon, PauseIcon, PlayIcon, XIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { formatInteger, formatPercent, formatTime } from "../../../shared/format.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { type DashboardSearch, dashboardQuery, floorPlanQuery } from "./api.ts";
import { FloorPlan, MonthProgress } from "./charts.tsx";

const VIEWS = ["Indicadores", "Plano en vivo", "Avance del mes"] as const;
/** Cada vista se muestra 20 s; los datos se refrescan cada minuto. */
const ROTATE_MS = 20_000;

/** Tema nocturno mientras la sala está abierta (§5: pantallas grandes en la pared). */
function useNightTheme() {
	useEffect(() => {
		const previous = document.documentElement.dataset.theme;
		document.documentElement.dataset.theme = "night";
		return () => {
			if (previous) document.documentElement.dataset.theme = previous;
			else delete document.documentElement.dataset.theme;
		};
	}, []);
}

function BigNumber({
	label,
	value,
	sub,
	tone,
}: {
	label: string;
	value: string;
	sub?: string;
	tone?: "ok" | "fail" | undefined;
}) {
	return (
		<section className="flex flex-col gap-2 rounded-lg border border-rule p-5" aria-label={label}>
			<h2 className="text-lg text-graphite">{label}</h2>
			<p
				className={cx(
					"font-mono text-5xl font-semibold tabular 2xl:text-6xl",
					tone === "ok" && "text-ok",
					tone === "fail" && "text-fail-strong",
				)}
			>
				{value}
			</p>
			{sub && <p className="text-base text-graphite">{sub}</p>}
		</section>
	);
}

/** Sala de situación (§4.7): pantalla completa, oscura, con refresco y rotación de vistas. */
export function SituationRoomPage({ search }: { search: DashboardSearch }) {
	useNightTheme();
	const root = useRef<HTMLDivElement>(null);
	const [view, setView] = useState(0);
	const [paused, setPaused] = useState(false);
	const { data, dataUpdatedAt } = useQuery(dashboardQuery(search));
	const plan = useQuery(floorPlanQuery(search.sede ?? data?.filters.siteId ?? undefined));

	useEffect(() => {
		if (paused) return;
		const timer = window.setInterval(() => setView((v) => (v + 1) % VIEWS.length), ROTATE_MS);
		return () => window.clearInterval(timer);
	}, [paused]);

	const pick = (key: string) => data?.indicators.find((i) => i.key === key);
	const ratio = (key: string) => {
		const ind = pick(key);
		if (!ind || ind.value === null) return { value: "–", tone: undefined };
		return {
			value: formatPercent(ind.value),
			tone:
				ind.meetsTarget === null
					? undefined
					: ind.meetsTarget
						? ("ok" as const)
						: ("fail" as const),
			sub:
				ind.target === null
					? undefined
					: `${ind.targetIsExample ? "Meta de ejemplo" : "Meta"} ${formatPercent(ind.target, 0)} · ${ind.meetsTarget ? "cumple" : "no cumple"}`,
		};
	};

	return (
		<div ref={root} className="fixed inset-0 z-40 flex flex-col overflow-auto bg-paper text-ink">
			<header className="flex flex-wrap items-center justify-between gap-4 border-b border-rule px-6 py-4">
				<div>
					<p className="eyebrow">Sala de situación · desincrustación</p>
					<h1 className="text-2xl font-semibold">{VIEWS[view]}</h1>
				</div>
				<nav aria-label="Vistas" className="flex items-center gap-2">
					{VIEWS.map((v, i) => (
						<button
							key={v}
							type="button"
							aria-pressed={view === i}
							onClick={() => setView(i)}
							className={cx(
								"min-h-11 rounded-sm border px-3 text-sm font-semibold",
								view === i ? "border-ink bg-highlight text-ink" : "border-rule text-graphite",
							)}
						>
							{v}
						</button>
					))}
				</nav>
				<div className="flex items-center gap-2">
					<span className="text-sm text-graphite" aria-live="polite">
						{dataUpdatedAt ? `Actualizado ${formatTime(new Date(dataUpdatedAt))}` : "Cargando…"}
					</span>
					<Button
						variant="secondary"
						onClick={() => setPaused(!paused)}
						icon={paused ? <PlayIcon size={16} /> : <PauseIcon size={16} />}
					>
						{paused ? "Reanudar rotación" : "Pausar rotación"}
					</Button>
					<Button
						variant="secondary"
						onClick={() => void root.current?.requestFullscreen?.()}
						icon={<ArrowsOutIcon size={16} />}
					>
						Pantalla completa
					</Button>
					<Link
						to="/tablero"
						search={search}
						className="inline-flex min-h-9 items-center gap-1 rounded-sm px-3 text-sm font-semibold"
					>
						<XIcon aria-hidden size={16} />
						Salir
					</Link>
				</div>
			</header>
			<main key={view} className="rise flex-1 p-6">
				{!data && <p className="text-xl text-graphite">Cargando indicadores…</p>}
				{data && view === 0 && (
					<div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
						{(
							[
								["program_compliance", "Cumplimiento del programa"],
								["timeliness", "Realizadas a tiempo"],
								["atp_first_pass", "Luminometría a la primera"],
								["signed_rounds", "Rondas firmadas"],
							] as const
						).map(([key, label]) => {
							const r = ratio(key);
							return (
								<BigNumber
									key={key}
									label={label}
									value={r.value}
									tone={r.tone}
									{...(r.sub ? { sub: r.sub } : {})}
								/>
							);
						})}
						<BigNumber
							label="Cobertura del mes"
							value={
								data.live.coverage.value === null ? "–" : formatPercent(data.live.coverage.value)
							}
							sub={`${formatInteger(data.live.coverage.covered)} de ${formatInteger(data.live.coverage.total)} visitados este mes`}
						/>
						<BigNumber
							label="Vencidas abiertas"
							value={formatInteger(data.live.overdue.total)}
							tone={data.live.overdue.total > 0 ? "fail" : "ok"}
							sub={data.live.overdue.buckets.map((b) => `${b.label}: ${b.n}`).join(" · ")}
						/>
						<BigNumber
							label="Rondas sin firmar"
							value={formatInteger(data.live.unsigned.n)}
							sub={`${formatInteger(data.live.unsigned.overThreshold)} fuera de plazo`}
						/>
						<BigNumber
							label="Realizadas este mes"
							value={formatInteger(data.month.days.reduce((n, d) => n + d.done, 0))}
							sub={`de ${formatInteger(data.month.days.reduce((n, d) => n + d.scheduled, 0))} programadas`}
						/>
					</div>
				)}
				{view === 1 && plan.data && <FloorPlan data={plan.data} large />}
				{data && view === 2 && (
					<div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
						<section
							className="rounded-lg border border-rule p-5"
							aria-label="Avance del mes por día"
						>
							<h2 className="mb-3 text-xl font-semibold">Avance del mes por día</h2>
							<MonthProgress data={data.month} />
						</section>
						<section
							className="rounded-lg border border-rule p-5"
							aria-label="Superficies críticas"
						>
							<h2 className="mb-3 text-xl font-semibold">Superficies que más fallan</h2>
							{data.hotspots.length === 0 && (
								<p className="text-lg text-graphite">Sin mediciones suficientes en el periodo.</p>
							)}
							<ol className="flex flex-col gap-2 text-lg">
								{data.hotspots.slice(0, 6).map((h, i) => (
									<li
										key={h.surface}
										className="flex justify-between gap-4 border-b border-rule pb-2"
									>
										<span>
											{i + 1}. {h.surface}
										</span>
										<span className="font-mono font-semibold tabular">
											{formatPercent(h.failRate)}
										</span>
									</li>
								))}
							</ol>
						</section>
					</div>
				)}
			</main>
		</div>
	);
}
