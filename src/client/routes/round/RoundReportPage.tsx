import { ArrowLeftIcon, FlaskIcon, NotePencilIcon, PrinterIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { createPortal, flushSync } from "react-dom";
import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { readingMeets, readingsStatus } from "../../../shared/round/schemas.ts";
import { monthRange } from "../../../shared/scheduling/days.ts";
import { todayInBogota } from "../../../shared/work-order/overdue.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { SkeletonList, step } from "../../ui/motion.tsx";
import { RoundBadge } from "../../ui/RoundBadge.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { MeetsTag } from "../../ui/StatusTag.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { ClassPicker, type PlaceFilter, PlaceSelects } from "../schedule/filters.tsx";
import { type RoundOrder, ROUNDS_KEY, type StoredRound } from "./api.ts";
import { RoundSheet } from "./RoundSheet.tsx";

type View = "visits" | "missing" | "sheets";

export interface RoundReportSearch extends PlaceFilter {
	/** Órdenes separadas por comas; sin ellas, se usa el rango de fechas. */
	ids?: string | undefined;
	from?: string | undefined;
	to?: string | undefined;
	view?: View | undefined;
}

/** Una visita realizada, en la fecha en que se marcó. Sin ronda, falta registrarla. */
interface Visit {
	order: RoundOrder;
	visitDate: string;
	round: StoredRound | null;
}
type Sheet = Visit & { round: StoredRound };

/** Visitas por informe: más de esto conviene partirlo por semanas o por servicio. */
const MAX_VISITS = 400;

async function fetchVisits(params: URLSearchParams) {
	const items: Visit[] = [];
	let after: string | null = null;
	do {
		const query = new URLSearchParams(params);
		if (after) query.set("after", after);
		const page: { items: Visit[]; next: string | null } = await api(`/rounds/report?${query}`);
		items.push(...page.items);
		after = page.next;
	} while (after && items.length < MAX_VISITS);
	return { items: items.slice(0, MAX_VISITS), truncated: Boolean(after) };
}

const plural = (n: number, one: string, many: string) =>
	`${formatInteger(n)} ${n === 1 ? one : many}`;

/**
 * Informe de rondas (ADR 0029). Toda visita marcada como realizada entra sola en su fecha; desde
 * aquí se le registra la luminometría, y cada ronda llena se imprime con el estilo del formato.
 */
export function RoundReportPage({
	search,
	onSearch,
}: {
	search: RoundReportSearch;
	onSearch: (patch: Partial<RoundReportSearch>) => void;
}) {
	const roles = rolesOf(useSession());
	const canWrite = roles.some((r) => r === "coordinator" || r === "biomedical" || r === "admin");
	const month = monthRange(todayInBogota().slice(0, 7));
	const from = search.from ?? month.from;
	const to = search.to ?? month.to;
	// Una ronda abierta por su enlace va directo a la hoja.
	const view = search.view ?? (search.ids ? "sheets" : "visits");
	const params = new URLSearchParams();
	if (search.ids) params.set("ids", search.ids);
	else {
		params.set("from", from);
		params.set("to", to);
		for (const key of ["siteId", "unitId", "assetClass"] as const) {
			const value = search[key];
			if (value) params.set(key, value);
		}
	}
	const invalid = !search.ids && from > to;
	const report = useQuery({
		queryKey: [...ROUNDS_KEY, "report", params.toString()],
		queryFn: () => fetchVisits(params),
		enabled: !invalid,
	});
	const visits = useMemo(() => report.data?.items ?? [], [report.data]);
	const sheets = useMemo(() => visits.filter((v): v is Sheet => v.round !== null), [visits]);
	const missing = useMemo(() => visits.filter((v) => !v.round?.readings.length), [visits]);
	const unfilled = visits.length - sheets.length;

	const print = () => {
		if (view !== "sheets") flushSync(() => onSearch({ view: "sheets" }));
		// Un cuadro después, con las hojas ya en la página.
		window.requestAnimationFrame(() => window.setTimeout(() => window.print(), 50));
	};

	return (
		<>
			<PageHeader
				title="Informe de rondas"
				eyebrow="Ronda actividades desincrustación"
				actions={
					<>
						<Link to="/ronda" className={buttonClasses("quiet")}>
							<ArrowLeftIcon aria-hidden="true" size={18} />
							Volver a Ronda
						</Link>
						<Button icon={<PrinterIcon size={18} />} onClick={print} disabled={sheets.length === 0}>
							Imprimir o guardar PDF
						</Button>
					</>
				}
			>
				Cada visita marcada como realizada entra aquí, en la fecha en que se hizo.
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				{!search.ids && (
					<section aria-label="Filtros" className="flex flex-wrap items-end gap-3">
						<Field
							label="Desde"
							type="date"
							value={from}
							onChange={(e) => e.target.value && onSearch({ from: e.target.value })}
						/>
						<Field
							label="Hasta"
							type="date"
							value={to}
							onChange={(e) => e.target.value && onSearch({ to: e.target.value })}
							error={invalid ? "Debe ser posterior a la inicial." : undefined}
						/>
						<PlaceSelects value={search} onChange={onSearch} hideFloor />
						<ClassPicker
							value={search.assetClass}
							onChange={(assetClass) => onSearch({ assetClass })}
						/>
					</section>
				)}
				{report.isError ? (
					<Message tone="fail" title="No se pudo preparar el informe">
						{report.error instanceof ApiProblem ? report.error.problem.detail : "Intente de nuevo."}
					</Message>
				) : invalid ? null : report.isPending ? (
					<SkeletonList label="Preparando el informe…" rows={3} />
				) : visits.length === 0 ? (
					<EmptyState title="No hay visitas realizadas">
						{search.ids
							? "Marque la visita como realizada o guarde su ronda para verla aquí."
							: `Ninguna entre el ${formatIsoDay(from)} y el ${formatIsoDay(to)} con esos filtros.`}
					</EmptyState>
				) : (
					<>
						<div className="flex flex-wrap items-center justify-between gap-3">
							<Segmented<View>
								legend="Vista del informe"
								hideLegend
								value={view}
								onChange={(v) => onSearch({ view: v })}
								options={[
									{ value: "visits", label: "Visitas" },
									{ value: "missing", label: "Sin luminometría" },
									{ value: "sheets", label: "Hojas del formato" },
								]}
							/>
							<p className="text-sm text-graphite" aria-live="polite">
								{plural(visits.length, "visita realizada", "visitas realizadas")} ·{" "}
								{formatInteger(missing.length)} sin luminometría
							</p>
						</div>
						{report.data?.truncated && (
							<Message tone="caution" title={`Se muestran las primeras ${MAX_VISITS} visitas`}>
								Acorte las fechas o elija un servicio para ver las demás.
							</Message>
						)}
						{view === "sheets" ? (
							<Sheets sheets={sheets} unfilled={unfilled} />
						) : (
							<VisitDays visits={view === "missing" ? missing : visits} canWrite={canWrite} />
						)}
					</>
				)}
			</div>
		</>
	);
}

/** Las visitas agrupadas por el día en que se realizaron, de la más reciente a la más antigua. */
function VisitDays({ visits, canWrite }: { visits: readonly Visit[]; canWrite: boolean }) {
	const days = useMemo(() => {
		const map = new Map<string, Visit[]>();
		for (const v of visits) map.set(v.visitDate, [...(map.get(v.visitDate) ?? []), v]);
		return [...map].reverse();
	}, [visits]);
	if (days.length === 0)
		return (
			<EmptyState title="Todo tiene luminometría">
				Las visitas de estas fechas ya tienen sus mediciones.
			</EmptyState>
		);
	return days.map(([day, list], d) => (
		<section key={day} aria-labelledby={`dia-${day}`} className="flex flex-col gap-3">
			<h2 id={`dia-${day}`} className="flex items-baseline gap-2 text-lg font-semibold">
				<time dateTime={day}>{formatIsoDay(day)}</time>
				<span className="text-sm font-normal text-graphite">
					{plural(list.length, "visita", "visitas")}
				</span>
			</h2>
			<ul className="flex flex-col gap-2">
				{list.map((v, i) => (
					<VisitRow key={v.order.id} visit={v} index={d + i} canWrite={canWrite} />
				))}
			</ul>
		</section>
	));
}

function VisitRow({ visit, index, canWrite }: { visit: Visit; index: number; canWrite: boolean }) {
	const { order: o, round } = visit;
	const readings = round?.readings ?? [];
	const status = readingsStatus(readings);
	const signatures = round?.signatures.length ?? 0;
	const fill = canWrite && status === "none" && signatures === 0 && o.status !== "closed";
	return (
		<li
			className="rise surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 p-4 lg:grid-cols-[minmax(0,1fr)_13rem_10rem_15rem]"
			style={step(index)}
		>
			<div className="flex min-w-0 flex-col">
				<span className="font-mono text-lg leading-tight font-semibold">{o.assetCode}</span>
				<span className="truncate text-sm">{o.assetName}</span>
				<span className="text-sm text-graphite">
					{o.unitName} · {o.floorName}
				</span>
			</div>
			<div className="flex flex-col items-end gap-1 text-sm lg:items-start">
				{status === "none" ? (
					<span className="inline-flex items-center gap-1.5 font-semibold text-caution">
						<FlaskIcon aria-hidden="true" size={16} />
						Sin luminometría
					</span>
				) : (
					<>
						<MeetsTag meets={status === "ok"} />
						<span className="text-xs text-graphite">
							{formatInteger(readings.filter(readingMeets).length)} de{" "}
							{plural(readings.length, "superficie cumple", "superficies cumplen")}
						</span>
					</>
				)}
			</div>
			<RoundBadge
				round={round ? (o.status === "closed" ? "signed" : "draft") : "none"}
				signatures={signatures}
			/>
			<Link
				to="/ronda/$id"
				params={{ id: o.id }}
				hash="luminometria"
				className={cx(
					buttonClasses(fill ? "primary" : "secondary"),
					"min-h-12 justify-self-end max-sm:col-span-2 max-sm:w-full lg:w-full",
				)}
			>
				{fill && <NotePencilIcon aria-hidden="true" size={18} />}
				{fill ? "Registrar luminometría" : "Ver la ronda"}
				<span className="sr-only"> de {o.assetCode}</span>
			</Link>
		</li>
	);
}

/** Una hoja por ronda, con la misma cuadrícula del formato en papel. */
function Sheets({ sheets, unfilled }: { sheets: readonly Sheet[]; unfilled: number }) {
	return (
		<>
			{unfilled > 0 && (
				<Message
					tone="caution"
					title={`${plural(unfilled, "visita no tiene", "visitas no tienen")} hoja todavía`}
				>
					Regístrelas en «Sin luminometría» para que salgan impresas.
				</Message>
			)}
			{sheets.length > 0 && (
				<div
					className="round-preview flex flex-col gap-8 overflow-x-auto rounded-lg bg-paper-sunk p-4 [&>*]:mx-auto [&>*]:shrink-0 [&>*]:[contain-intrinsic-size:auto_297mm] [&>*]:[content-visibility:auto]"
					tabIndex={0}
					role="region"
					aria-label="Vista previa del informe"
				>
					{sheets.map((s) => (
						<RoundSheet key={s.order.id} order={s.order} round={s.round} />
					))}
				</div>
			)}
			{createPortal(
				<div className="round-print-root" aria-hidden="true">
					{sheets.map((s) => (
						<RoundSheet key={s.order.id} order={s.order} round={s.round} />
					))}
				</div>,
				document.body,
			)}
		</>
	);
}
