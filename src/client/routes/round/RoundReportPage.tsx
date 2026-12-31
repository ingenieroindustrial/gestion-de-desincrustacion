import {
	ArrowLeftIcon,
	FilePdfIcon,
	FileTextIcon,
	FlaskIcon,
	NotePencilIcon,
	PrinterIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import {
	type DailyReport,
	dailyReports,
	dailyRole,
	dailyPending,
} from "../../../shared/round/daily.ts";
import { readingMeets, readingsStatus, SIGNATURE_ROLES } from "../../../shared/round/schemas.ts";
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
import { type PlaceFilter, PlaceSelects } from "../schedule/filters.tsx";
import { ROUNDS_KEY } from "./api.ts";
import { DailySignatures } from "./DailySignatures.tsx";
import { RoundSheet, type SheetVisit } from "./RoundSheet.tsx";

type View = "visits" | "missing" | "unsigned" | "review" | "sheets";

export interface RoundReportSearch extends PlaceFilter {
	/** Órdenes separadas por comas; sin ellas, se usa el rango de fechas. */
	ids?: string | undefined;
	from?: string | undefined;
	to?: string | undefined;
	view?: View | undefined;
	/** Una sola área, con los equipos que están en ella. */
	roomId?: string | undefined;
}

/** Una visita realizada, en la fecha en que se marcó. Sin ronda, falta registrarla. */
type Visit = SheetVisit;
type Report = DailyReport<Visit>;

/** Visitas por informe: más de esto conviene partirlo por semanas o filtrarlo por servicio. */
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
	if (!after) return { items, truncated: false };
	// El último día puede venir a medias: se deja fuera para no mostrar una hoja incompleta.
	const last = items.at(-1)?.visitDate;
	const whole = items.filter((v) => v.visitDate !== last);
	return { items: whole.length > 0 ? whole : items, truncated: true };
}

/** Nombre de la hoja: el área, o la que contiene al equipo. */
/** Un código como parte del nombre de un archivo. */
const fileSafe = (text: string) => text.replace(/[^\p{L}\p{N}-]+/gu, "-");

const placeOf = ({ order }: Visit) =>
	order.roomId
		? `${order.roomCode} · ${order.roomName}`
		: `${order.assetCode} · ${order.assetName}`;

const plural = (n: number, one: string, many: string) =>
	`${formatInteger(n)} ${n === 1 ? one : many}`;

/**
 * Informe de rondas (ADR 0029 y 0031). Toda visita marcada como realizada entra sola en su fecha;
 * desde aquí se le registra la luminometría. Cada área tiene una hoja
 * por día con sus equipos (ADR 0045), y se firma una sola vez.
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
	const pending = view === "unsigned" ? "sign" : view === "review" ? "review" : null;
	const params = new URLSearchParams();
	if (search.ids) params.set("ids", search.ids);
	else {
		params.set("from", from);
		params.set("to", to);
		for (const key of ["siteId", "unitId", "roomId"] as const) {
			const value = search[key];
			if (value) params.set(key, value);
		}
		// El servidor aparta las pendientes: así un rango largo no las deja fuera del tope.
		if (pending) params.set("pending", pending);
	}
	const invalid = !search.ids && from > to;
	const report = useQuery({
		queryKey: [...ROUNDS_KEY, "report", params.toString()],
		queryFn: () => fetchVisits(params),
		enabled: !invalid,
	});
	const visits = useMemo(() => report.data?.items ?? [], [report.data]);
	const reports = useMemo(() => dailyReports(visits), [visits]);
	const shown = useMemo(
		() => (pending ? reports.filter((r) => dailyPending(r.visits) === pending) : reports),
		[reports, pending],
	);
	const sheets = view === "sheets" || pending !== null;
	const missing = visits.filter((v) => !v.round?.readings.length).length;

	const [pdf, setPdf] = useState<{ done: number; failed?: boolean } | null>(null);
	const downloadPdf = async () => {
		setPdf({ done: 0 });
		try {
			const [{ sheetsPdf }, { download }] = await Promise.all([
				import("./sheet-pdf.ts"),
				import("../catalog/import/excel.ts"),
			]);
			if (!sheets) flushSync(() => onSearch({ view: "sheets" }));
			// Un cuadro después, con las hojas ya en la página.
			await new Promise((resolve) => window.setTimeout(resolve, 100));
			const nodes = [...document.querySelectorAll(".round-preview .round-sheet")];
			if (nodes.length === 0) throw new Error("No hay hojas en la página");
			const [only] = shown.length === 1 ? shown : [];
			const name = only?.visits[0]
				? `ronda_${fileSafe(only.visits[0].order.roomCode ?? only.visits[0].order.assetCode)}_${only.date}`
				: `rondas_${from}_${to}`;
			const blob = await sheetsPdf(nodes, name, (done) => setPdf({ done }));
			download(blob, `${name}.pdf`);
			setPdf(null);
		} catch {
			setPdf({ done: 0, failed: true });
		}
	};
	const working = pdf !== null && !pdf.failed;

	const print = () => {
		if (!sheets) flushSync(() => onSearch({ view: "sheets" }));
		// Un cuadro después, con las hojas ya en la página.
		window.requestAnimationFrame(() => window.setTimeout(() => window.print(), 50));
	};

	return (
		<>
			<PageHeader
				guide="roundReport"
				title="Informe de rondas"
				eyebrow="Ronda actividades desincrustación"
				actions={
					<>
						<Link to="/ronda" className={buttonClasses("quiet")}>
							<ArrowLeftIcon aria-hidden="true" size={18} />
							Volver a Ronda
						</Link>
						<Button
							variant="secondary"
							icon={<PrinterIcon size={18} />}
							onClick={print}
							disabled={shown.length === 0 || working}
						>
							Imprimir
						</Button>
						<Button
							icon={<FilePdfIcon size={18} />}
							onClick={() => void downloadPdf()}
							disabled={shown.length === 0 || working}
						>
							{working
								? `Preparando ${pdf.done} de ${formatInteger(shown.length)}…`
								: "Descargar PDF"}
						</Button>
					</>
				}
			>
				Una hoja por fecha de realización y área. Cada visita realizada se agrega automáticamente a
				la suya.
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				{pdf?.failed && (
					<Message tone="fail" title="No se pudo preparar el PDF">
						Revisa la conexión e intenta de nuevo.
					</Message>
				)}
				{!search.ids && !search.roomId && (
					<section aria-label="Filtros" className="controls flex flex-wrap items-end gap-3">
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
					</section>
				)}
				{report.isError ? (
					<Message tone="fail" title="No se pudo preparar el informe">
						{report.error instanceof ApiProblem ? report.error.problem.detail : "Intenta de nuevo."}
					</Message>
				) : invalid ? null : report.isPending ? (
					<SkeletonList label="Preparando el informe…" rows={3} />
				) : visits.length === 0 ? (
					<EmptyState title="No hay visitas realizadas">
						{search.ids
							? "Marca la visita como realizada o guarda su ronda para verla aquí."
							: `Ninguna entre el ${formatIsoDay(from)} y el ${formatIsoDay(to)} con esos filtros.`}
					</EmptyState>
				) : (
					<>
						<div className="controls flex flex-wrap items-center justify-between gap-3">
							<Segmented<View>
								legend="Vista del informe"
								hideLegend
								value={view}
								onChange={(v) => onSearch({ view: v })}
								options={[
									{ value: "visits", label: "Visitas" },
									{ value: "missing", label: "Sin luminometría" },
									{ value: "unsigned", label: "Por firmar", hint: "Entregado y recibido" },
									{ value: "review", label: "Por revisar", hint: "Firma de revisado" },
									{ value: "sheets", label: "Hojas del formato" },
								]}
							/>
							<p className="wide text-sm text-graphite" aria-live="polite">
								{pending ? (
									`${plural(shown.length, "hoja", "hojas")} por ${pending === "sign" ? "firmar" : "revisar"}`
								) : (
									<>
										{plural(visits.length, "visita realizada", "visitas realizadas")} en{" "}
										{plural(reports.length, "hoja", "hojas")} · {formatInteger(missing)} sin
										luminometría
									</>
								)}
							</p>
						</div>
						{report.data?.truncated && (
							<Message
								tone="caution"
								title={`Se muestran las primeras ${formatInteger(visits.length)} visitas`}
							>
								Acorta las fechas o elige un servicio para ver las demás.
							</Message>
						)}
						{pending && shown.length === 0 ? (
							<EmptyState title={pending === "sign" ? "No falta firmar" : "No falta revisar"}>
								{pending === "sign"
									? "Las hojas de estas fechas ya tienen la firma de quien entrega y de quien recibe."
									: "Ninguna hoja de estas fechas espera la firma de quien revisa."}
							</EmptyState>
						) : sheets ? (
							<Sheets reports={shown} canWrite={canWrite} />
						) : (
							<ReportDays reports={reports} onlyMissing={view === "missing"} canWrite={canWrite} />
						)}
					</>
				)}
			</div>
		</>
	);
}

/** Días, del más reciente al más antiguo; dentro, una tarjeta por hoja. */
function ReportDays({
	reports,
	onlyMissing,
	canWrite,
}: {
	reports: readonly Report[];
	onlyMissing: boolean;
	canWrite: boolean;
}) {
	const days = useMemo(() => {
		const map = new Map<string, { report: Report; shown: Visit[] }[]>();
		for (const report of reports) {
			const shown = onlyMissing
				? report.visits.filter((v) => !v.round?.readings.length)
				: report.visits;
			if (shown.length > 0)
				map.set(report.date, [...(map.get(report.date) ?? []), { report, shown }]);
		}
		return [...map].reverse();
	}, [reports, onlyMissing]);
	if (days.length === 0)
		return (
			<EmptyState title="Todo tiene luminometría">
				Las visitas de estas fechas ya tienen sus mediciones.
			</EmptyState>
		);
	return days.map(([day, list], d) => (
		<section key={day} aria-labelledby={`dia-${day}`} className="flex flex-col gap-4">
			<h2 id={`dia-${day}`} className="text-xl font-semibold">
				<time dateTime={day}>{formatIsoDay(day)}</time>
			</h2>
			{list.map(({ report, shown }, i) => (
				<ReportCard
					key={report.key}
					report={report}
					shown={shown}
					index={d + i}
					canWrite={canWrite}
				/>
			))}
		</section>
	));
}

/** La hoja de un área en un día: sus visitas y el paso a verla y firmarla. */
function ReportCard({
	report,
	shown,
	index,
	canWrite,
}: {
	report: Report;
	shown: readonly Visit[];
	index: number;
	canWrite: boolean;
}) {
	const [first] = report.visits;
	if (!first) return null;
	const { order } = first;
	const place = placeOf(first);
	const signatures = SIGNATURE_ROLES.filter(
		(r) => dailyRole(report.visits, r).unsigned.length === 0,
	).length;
	return (
		<article
			className="rise surface overflow-hidden"
			style={step(index)}
			aria-label={`${place}, ${formatIsoDay(report.date)}`}
		>
			<header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-rule bg-paper-sunk p-4">
				<div className="min-w-48 flex-1">
					<h3 className="text-lg font-semibold">{place}</h3>
					<p className="text-sm text-graphite">
						{order.unitName} · {plural(report.visits.length, "visita", "visitas")} ·{" "}
						{signatures === 3 ? "Hoja firmada" : `${signatures} de 3 firmas`}
					</p>
				</div>
				<Link
					to="/ronda/informe"
					search={{
						from: report.date,
						to: report.date,
						roomId: report.placeId,
						view: "sheets",
					}}
					className={cx(buttonClasses("secondary"), "min-h-12 max-sm:w-full sm:max-lg:w-60")}
				>
					<FileTextIcon aria-hidden="true" size={18} />
					{canWrite && signatures < 3 ? "Ver hoja y firmar" : "Ver hoja"}
					<span className="sr-only">
						{" "}
						de {place} del {formatIsoDay(report.date)}
					</span>
				</Link>
			</header>
			<ul className="divide-y divide-rule">
				{shown.map((v) => (
					<VisitRow key={v.order.id} visit={v} canWrite={canWrite} />
				))}
			</ul>
		</article>
	);
}

function VisitRow({ visit, canWrite }: { visit: Visit; canWrite: boolean }) {
	const { order: o, round } = visit;
	const readings = round?.readings ?? [];
	const status = readingsStatus(readings);
	const signatures = round?.signatures.length ?? 0;
	const fill = canWrite && status === "none" && signatures === 0 && o.status !== "closed";
	return (
		<li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 p-4 lg:grid-cols-[minmax(0,1fr)_13rem_10rem_15rem]">
			<div className="flex min-w-0 flex-col max-sm:col-span-2">
				<span className="font-mono text-lg leading-tight font-semibold">{o.assetCode}</span>
				<span className="text-sm lg:truncate">{o.assetName}</span>
				<span className="text-sm text-graphite">{o.floorName}</span>
			</div>
			<div className="flex flex-col gap-1 text-sm max-sm:order-1 max-sm:items-end sm:max-lg:items-end">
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
				round={
					!round
						? "none"
						: o.status !== "closed"
							? "draft"
							: round.signatures.some((s) => s.role === "reviewed")
								? "signed"
								: "review"
				}
				signatures={signatures}
			/>
			<Link
				to="/ronda/$id"
				params={{ id: o.id }}
				hash="luminometria"
				className={cx(
					buttonClasses(fill ? "primary" : "secondary"),
					"min-h-12 justify-self-end max-sm:order-2 max-sm:col-span-2 max-sm:w-full sm:max-lg:w-60 lg:w-full",
				)}
			>
				{fill && <NotePencilIcon aria-hidden="true" size={18} />}
				{fill ? "Registrar luminometría" : "Ver la ronda"}
				<span className="sr-only"> de {o.assetCode}</span>
			</Link>
		</li>
	);
}

/** Las hojas con la cuadrícula del formato en papel, cada una con sus firmas. */
function Sheets({ reports, canWrite }: { reports: readonly Report[]; canWrite: boolean }) {
	return (
		<>
			{reports.map((r) => (
				// Sin `content-visibility`: al tomar su alto real, una hoja aplazada corría el botón de firmar
				// entre presionar y soltar, y en iPhone el toque se perdía.
				<div key={r.key} className="flex flex-col gap-3">
					{canWrite && r.visits[0] && (
						<DailySignatures visits={r.visits} place={placeOf(r.visits[0])} />
					)}
					<div
						className="round-preview overflow-x-auto rounded-lg bg-paper-sunk p-4 [&>*]:mx-auto"
						tabIndex={0}
						role="region"
						aria-label={`Hoja de ${r.visits[0] ? placeOf(r.visits[0]) : ""} del ${formatIsoDay(r.date)}`}
					>
						<RoundSheet visits={r.visits} />
					</div>
				</div>
			))}
			{createPortal(
				<div className="round-print-root" aria-hidden="true">
					{reports.map((r) => (
						<RoundSheet key={r.key} visits={r.visits} />
					))}
				</div>,
				document.body,
			)}
		</>
	);
}
