import { DownloadSimpleIcon, FileTextIcon, PrinterIcon } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import {
	formatDateTime,
	formatInteger,
	formatIsoDay,
	formatMonth,
	formatPercent,
	formatPointDelta,
} from "../../../shared/format.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Message } from "../../ui/Message.tsx";
import { SkeletonList } from "../../ui/motion.tsx";
import { Select } from "../../ui/Select.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { SiteSelect } from "../schedule/filters.tsx";
import { downloadAtpCsv, downloadAtpXlsx, fetchAtpRows } from "./exports.ts";

interface MonthlyReport {
	month: string;
	range: { from: string; to: string; prevFrom: string; prevTo: string };
	site: string | null;
	sites: { id: string; name: string }[];
	indicators: Array<{
		key: string;
		label: string;
		unit: string;
		formula: string;
		higherIsBetter: boolean;
		value: number | null;
		numerator: number;
		denominator: number;
		previous: number | null;
		target: number | null;
		targetIsExample: boolean;
		meetsTarget: boolean | null;
	}>;
	units: Array<{
		unitId: string;
		unit: string;
		floor: string;
		metrics: Record<string, number | null>;
	}>;
	hotspots: Array<{ surface: string; fails: number; n: number; failRate: number }>;
	/** Lo que no se hizo en el mes: sigue vencido o pasó al ciclo siguiente. */
	notDone: Array<{
		id: string;
		code: string;
		assetCode: string;
		asset: string;
		unit: string;
		scheduledDate: string;
		status: WorkOrderStatus;
	}>;
	notes: Array<{ id: string; body: string; createdAt: string; author: string }>;
	generatedAt: string;
}

const UNIT_COLUMNS = [
	["program_compliance", "Cumplimiento"],
	["timeliness", "A tiempo"],
	["atp_first_pass", "Luminometría a la primera"],
	["checkpoint_pass", "Superficies conformes"],
	["signed_rounds", "Rondas firmadas"],
] as const;

function lastMonths(count: number): string[] {
	const now = new Date();
	const months: string[] = [];
	for (let i = 0; i < count; i++) {
		const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
		months.push(d.toISOString().slice(0, 7));
	}
	return months;
}

function value(ind: MonthlyReport["indicators"][number], v: number | null) {
	if (v === null) return "–";
	return ind.unit === "average"
		? v.toLocaleString("es-CO", { maximumFractionDigits: 2 })
		: formatPercent(v);
}

/** Cuerpo del informe: el mismo en pantalla y en la hoja impresa. */
function ReportBody({ report, print = false }: { report: MonthlyReport; print?: boolean }) {
	const th = "py-1.5 pr-2 text-left font-semibold";
	return (
		<div className={cx("flex flex-col gap-6", print && "gap-4")}>
			<header className="flex flex-col gap-1 border-b-2 border-ink pb-2">
				<p className="eyebrow">Clínica Medical · Comité de Infecciones</p>
				<h2 className="text-xl font-semibold">
					Informe de desincrustación · {formatMonth(report.month)}
				</h2>
				<p className="text-sm text-graphite">
					{report.site ?? "Todas las sedes"} · del {formatIsoDay(report.range.from)} al{" "}
					{formatIsoDay(report.range.to)}, frente a {formatMonth(report.range.prevFrom.slice(0, 7))}{" "}
					· generado {formatDateTime(report.generatedAt)}
				</p>
			</header>

			<section aria-label="Indicadores">
				<h3 className="mb-2 font-semibold">1. Indicadores</h3>
				<div
					className="overflow-x-auto print:overflow-visible"
					tabIndex={print ? undefined : 0}
					role="region"
					aria-label="Tabla (desplazable)"
				>
					<table className="stack w-full text-sm">
						<thead>
							<tr className="border-b border-rule text-xs text-graphite">
								<th scope="col" className={th}>
									Indicador
								</th>
								<th scope="col" className="py-1.5 pr-2 text-right font-semibold">
									Mes
								</th>
								<th scope="col" className="py-1.5 pr-2 text-right font-semibold">
									Mes anterior
								</th>
								<th scope="col" className="py-1.5 pr-2 text-right font-semibold">
									Meta
								</th>
								<th scope="col" className={th}>
									Resultado
								</th>
							</tr>
						</thead>
						<tbody>
							{report.indicators.map((ind) => (
								<tr key={ind.key} className="border-b border-rule align-top">
									<th scope="row" className="py-1.5 pr-2 text-left font-normal">
										<span className="font-semibold">{ind.label}</span>
										<span className="block text-2xs text-graphite max-sm:hidden print:block">
											{ind.formula}
										</span>
									</th>
									<td
										data-label="Mes"
										className="py-1.5 pr-2 text-right font-mono font-semibold tabular"
									>
										{value(ind, ind.value)}
										{ind.denominator > 0 && ind.unit === "ratio" && (
											<span className="block text-2xs font-normal whitespace-nowrap text-graphite">
												{formatInteger(ind.numerator)} de {formatInteger(ind.denominator)}
											</span>
										)}
									</td>
									<td
										data-label="Mes anterior"
										className="py-1.5 pr-2 text-right font-mono tabular"
									>
										{value(ind, ind.previous)}
										{ind.value !== null && ind.previous !== null && ind.unit === "ratio" && (
											<span className="block text-2xs text-graphite">
												{formatPointDelta(ind.value - ind.previous)}
											</span>
										)}
									</td>
									<td data-label="Meta" className="py-1.5 pr-2 text-right font-mono tabular">
										{ind.target === null ? "–" : formatPercent(ind.target, 0)}
										{ind.targetIsExample && (
											<span className="block text-2xs text-caution">Ejemplo</span>
										)}
									</td>
									<td data-label="Resultado" className="py-1.5 pr-2">
										{ind.meetsTarget === null ? (
											<span className="text-graphite">Sin meta o sin datos</span>
										) : ind.meetsTarget ? (
											<span className="font-semibold whitespace-nowrap text-ok">✓ Cumple</span>
										) : (
											<span className="font-semibold whitespace-nowrap text-fail-strong">
												✗ No cumple
											</span>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<p className="mt-1 text-2xs text-graphite">
					Las metas marcadas «Ejemplo» deben validarse con el Comité de Infecciones.
				</p>
			</section>

			<section aria-label="Por servicio">
				<h3 className="mb-2 font-semibold">2. Por servicio</h3>
				<div
					className="overflow-x-auto print:overflow-visible"
					tabIndex={print ? undefined : 0}
					role="region"
					aria-label="Tabla (desplazable)"
				>
					<table className="stack w-full text-sm">
						<thead>
							<tr className="border-b border-rule text-xs text-graphite">
								<th scope="col" className={th}>
									Servicio
								</th>
								{UNIT_COLUMNS.map(([key, label]) => (
									<th key={key} scope="col" className="py-1.5 pr-2 text-right font-semibold">
										{label}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{report.units.map((u) => (
								<tr key={u.unitId} className="border-b border-rule">
									<th scope="row" className="py-1.5 pr-2 text-left font-normal">
										<span className="font-semibold">{u.unit}</span>
										{u.unit !== u.floor && <span className="text-graphite"> · {u.floor}</span>}
									</th>
									{UNIT_COLUMNS.map(([key, label]) => (
										<td
											key={key}
											data-label={label}
											className="py-1.5 pr-2 text-right font-mono tabular"
										>
											{u.metrics[key] == null ? "–" : formatPercent(u.metrics[key] as number)}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>

			<section aria-label="Superficies que más fallan">
				<h3 className="mb-2 font-semibold">3. Superficies que más fallan</h3>
				{report.hotspots.length === 0 ? (
					<p className="text-sm text-graphite">Ninguna superficie falló en la primera medición.</p>
				) : (
					<ol className="flex flex-col text-sm">
						{report.hotspots.map((h) => (
							<li key={h.surface} className="flex justify-between gap-2 border-b border-rule py-1">
								<span>{h.surface}</span>
								<span className="font-mono tabular">
									{formatPercent(h.failRate)} ({h.fails} de {h.n})
								</span>
							</li>
						))}
					</ol>
				)}
			</section>

			<section aria-label="Visitas sin realizar">
				<h3 className="mb-2 font-semibold">4. Visitas que quedaron sin realizar</h3>
				{report.notDone.length === 0 ? (
					<p className="text-sm text-graphite">Todo lo programado hasta la fecha se realizó.</p>
				) : (
					<ul className="text-sm md:columns-2 md:gap-6 print:columns-2">
						{report.notDone.map((n) => (
							<li key={n.id} className="break-inside-avoid border-b border-rule py-1">
								<span className="font-mono font-semibold">{n.assetCode}</span> · {n.unit}
								<span className="block text-xs text-graphite">
									{formatIsoDay(n.scheduledDate)} ·{" "}
									{n.status === "cancelled" ? "pasó al ciclo siguiente" : "sigue vencida"}
								</span>
							</li>
						))}
					</ul>
				)}
			</section>

			<section aria-label="Acciones de mejora">
				<h3 className="mb-2 font-semibold">5. Acciones de mejora</h3>
				{report.notes.length === 0 && !print && (
					<p className="text-sm text-graphite">Aún no hay acciones registradas para este mes.</p>
				)}
				<ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
					{report.notes.map((n) => (
						<li key={n.id}>
							{n.body}{" "}
							<span className="text-2xs text-graphite">
								· {n.author}, {formatDateTime(n.createdAt)}
							</span>
						</li>
					))}
				</ol>
				{print && (
					<div className="mt-3 flex flex-col gap-6" aria-hidden="true">
						{[0, 1, 2, 3].map((i) => (
							<div key={i} className="border-b border-graphite" />
						))}
						<div className="mt-6 grid grid-cols-2 gap-12 text-xs">
							<div className="border-t border-ink pt-1">Líder de desincrustación</div>
							<div className="border-t border-ink pt-1">Comité de Infecciones</div>
						</div>
					</div>
				)}
			</section>
		</div>
	);
}

function NoteForm({ month, siteId }: { month: string; siteId: string }) {
	const client = useQueryClient();
	const [body, setBody] = useState("");
	const save = useMutation({
		mutationFn: () =>
			api("/reports/monthly/notes", {
				method: "POST",
				body: { month, siteId: siteId || null, body },
			}),
		onSuccess: async () => {
			setBody("");
			await client.invalidateQueries({ queryKey: ["reports", "monthly"] });
		},
	});
	return (
		<form
			className="flex flex-col gap-2"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<label className="flex flex-col gap-1.5 text-sm">
				<span className="font-semibold">Agregar acción de mejora</span>
				<span className="text-xs text-graphite">
					Queda en el informe con su autor y fecha. No se edita: para corregir, agrega otra.
				</span>
				<textarea
					className="min-h-20 rounded-sm border border-control bg-paper-raised p-2 text-sm"
					value={body}
					maxLength={2000}
					onChange={(e) => setBody(e.target.value)}
				/>
			</label>
			{save.error && (
				<Message tone="fail" title="No se guardó la acción">
					{save.error instanceof ApiProblem
						? (save.error.fieldError("body") ?? save.error.problem.detail)
						: "Intenta de nuevo."}
				</Message>
			)}
			<div className="controls">
				<Button
					type="submit"
					variant="secondary"
					disabled={body.trim().length < 3 || save.isPending}
				>
					{save.isPending ? "Guardando…" : "Agregar al informe"}
				</Button>
			</div>
		</form>
	);
}

function Exports({ from, to, siteId }: { from: string; to: string; siteId: string }) {
	const [status, setStatus] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const range = { from, to, siteId: siteId || undefined };
	const run = async (kind: "csv" | "xlsx") => {
		setError(null);
		try {
			setStatus("Reuniendo mediciones…");
			const { rows, truncated } = await fetchAtpRows(range, (n) =>
				setStatus(`Reuniendo mediciones: ${formatInteger(n)}`),
			);
			if (kind === "csv") await downloadAtpCsv(range, rows);
			else await downloadAtpXlsx(range, rows);
			setStatus(
				`${formatInteger(rows.length)} mediciones exportadas${truncated ? " (se alcanzó el máximo; acorta el rango)" : ""}.`,
			);
		} catch (e) {
			setStatus(null);
			setError(
				e instanceof ApiProblem ? (e.problem.detail ?? e.problem.title) : "No se pudo exportar.",
			);
		}
	};
	return (
		<section className="surface flex flex-col gap-3 p-4" aria-label="Exportaciones">
			<h2 className="font-semibold">Exportaciones del mes</h2>
			<p className="text-xs text-graphite">
				Se arman en este navegador. No incluyen datos de pacientes.
			</p>
			<div className="controls flex flex-wrap gap-2">
				<Button
					variant="secondary"
					onClick={() => run("xlsx")}
					icon={<DownloadSimpleIcon size={16} />}
				>
					Luminometría en Excel
				</Button>
				<Button
					variant="secondary"
					onClick={() => run("csv")}
					icon={<DownloadSimpleIcon size={16} />}
				>
					Luminometría en CSV
				</Button>
			</div>
			<p role="status" className="text-sm">
				{status}
			</p>
			{error && (
				<Message tone="fail" title="No se pudo exportar">
					{error}
				</Message>
			)}
		</section>
	);
}

/** Informes (§4.7): informe mensual imprimible al Comité de Infecciones y exportaciones. */
export function ReportsPage() {
	const roles = rolesOf(useSession());
	const canNote = roles.some(
		(r) => r === "coordinator" || r === "biomedical" || r === "quality" || r === "admin",
	);
	const months = lastMonths(13);
	const [month, setMonth] = useState(months[1] as string);
	const [siteId, setSiteId] = useState("");
	const report = useQuery({
		queryKey: ["reports", "monthly", month, siteId],
		queryFn: () =>
			api<MonthlyReport>(`/reports/monthly?month=${month}${siteId ? `&siteId=${siteId}` : ""}`),
	});
	return (
		<div className="flex flex-col">
			<PageHeader
				guide="reports"
				title="Informes"
				eyebrow="Comité de Infecciones"
				actions={
					<>
						<Link to="/ronda/informe" className={buttonClasses("secondary")}>
							<FileTextIcon aria-hidden="true" size={18} />
							Informe de rondas
						</Link>
						<Button
							onClick={() => window.print()}
							disabled={!report.data}
							icon={<PrinterIcon size={18} />}
						>
							Imprimir informe
						</Button>
					</>
				}
			>
				Informe mensual con indicadores, superficies que fallan, visitas sin realizar y acciones de
				mejora. Usa «Imprimir informe» y elige «Guardar como PDF» para enviarlo.
			</PageHeader>
			<div className="border-b border-rule px-4 py-3 md:px-8">
				<div className="controls flex flex-wrap items-end gap-4">
					<Select
						className="wide"
						label="Mes"
						value={month}
						onChange={(e) => setMonth(e.target.value)}
						options={months.map((m) => ({ value: m, label: formatMonth(m) }))}
					/>
					<SiteSelect value={siteId} onChange={(v) => setSiteId(v ?? "")} />
				</div>
			</div>
			<div className="grid grid-cols-1 gap-6 px-4 py-6 md:px-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
				<div className="surface min-w-0 p-4 md:p-6">
					{report.isPending && <SkeletonList label="Preparando el informe…" />}
					{report.error && (
						<Message tone="fail" title="No se pudo cargar el informe">
							{report.error instanceof ApiProblem
								? report.error.problem.detail
								: "Intenta de nuevo."}
						</Message>
					)}
					{report.data && <ReportBody report={report.data} />}
				</div>
				<aside className="flex flex-col gap-6">
					{report.data && (
						<Exports from={report.data.range.from} to={report.data.range.to} siteId={siteId} />
					)}
					{canNote && report.data && (
						<section className="surface p-4" aria-label="Acciones de mejora">
							<NoteForm month={month} siteId={siteId} />
						</section>
					)}
				</aside>
			</div>
			{report.data &&
				createPortal(
					<div className="report-print-root">
						<ReportBody report={report.data} print />
					</div>,
					document.body,
				)}
		</div>
	);
}
