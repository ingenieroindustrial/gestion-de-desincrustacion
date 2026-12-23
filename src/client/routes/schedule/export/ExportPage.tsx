import { ArrowLeftIcon, FileCsvIcon, FileXlsIcon, PrinterIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
	EXPORT_MAX_DAYS,
	EXPORT_MAX_ORDERS,
	type SheetGrouping,
	exportFileName,
	exportRow,
	sortForExport,
	toCsv,
} from "../../../../shared/export/schedule.ts";
import { formatInteger } from "../../../../shared/format.ts";
import { monthRange } from "../../../../shared/scheduling/days.ts";
import { todayInBogota } from "../../../../shared/work-order/overdue.ts";
import { WORK_ORDER_STATUSES, type WorkOrderStatus } from "../../../../shared/work-order/states.ts";
import { api, ApiProblem } from "../../../lib/api.ts";
import { Button, buttonClasses } from "../../../ui/Button.tsx";
import { Field } from "../../../ui/Field.tsx";
import { EmptyState, Message } from "../../../ui/Message.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { Select } from "../../../ui/Select.tsx";
import { download } from "../../catalog/import/excel.ts";
import { type Site, type Unit, useCatalogList } from "../../catalog/api.ts";
import { PageHeader } from "../../common/PageHeader.tsx";
import { type OrderItem, type OrderPage, toSearch, useCycleProgress } from "../api.ts";
import { cycleRange } from "../cycle-text.ts";
import { type PrintView, PrintViewOf } from "./PrintViews.tsx";
import { buildScheduleWorkbook } from "./xlsx.ts";

export interface ExportSearch {
	siteId?: string | undefined;
	unitId?: string | undefined;
	from?: string | undefined;
	to?: string | undefined;
}

type StatusScope = "active" | "pending" | "done" | "all";
/** En vez de un ciclo: todo lo que tiene fecha límite en un rango, con las puntuales. */
const BY_DATE = "fechas";

const SCOPES: Record<StatusScope, WorkOrderStatus[] | undefined> = {
	active: WORK_ORDER_STATUSES.filter((s) => s !== "cancelled"),
	pending: ["scheduled"],
	done: ["done", "closed"],
	all: undefined,
};

const daysBetween = (from: string, to: string) =>
	Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** Pide todas las páginas del listado (100 por página) hasta el tope de la exportación. */
async function fetchAll(search: string) {
	const items: OrderItem[] = [];
	let cursor: string | null = null;
	do {
		const page: OrderPage = await api<OrderPage>(
			`/work-orders?${search}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
		);
		items.push(...page.items);
		cursor = page.nextCursor;
	} while (cursor && items.length < EXPORT_MAX_ORDERS);
	return { items: items.slice(0, EXPORT_MAX_ORDERS), truncated: Boolean(cursor) };
}

/** Exportaciones de la programación (§4.8, ADR 0046): un ciclo o un rango de fechas en Excel, CSV o PDF. */
export function ExportPage({ search }: { search: ExportSearch }) {
	const today = todayInBogota();
	const month = monthRange(today.slice(0, 7));
	const [unitId, setUnitId] = useState(search.unitId ?? "");
	const [picked, setPicked] = useState(search.from || search.to ? BY_DATE : "");
	const [from, setFrom] = useState(search.from ?? month.from);
	const [to, setTo] = useState(search.to ?? month.to);
	const [scope, setScope] = useState<StatusScope>("active");
	const [grouping, setGrouping] = useState<SheetGrouping>("single");
	const [view, setView] = useState<PrintView>("list");
	const [busy, setBusy] = useState(false);
	const [buildError, setBuildError] = useState<string | null>(null);

	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const [chosenSite, setSiteId] = useState(search.siteId ?? "");
	const siteId = chosenSite || (sites.data?.[0]?.id ?? "");
	const progress = useCycleProgress(siteId || undefined);
	const cycles = progress.data?.cycles ?? [];
	const choice = picked || progress.data?.cycle?.id || BY_DATE;
	const cycle = cycles.find((c) => c.id === choice);
	const byDate = choice === BY_DATE;
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const siteNames = useMemo(
		() => new Map((sites.data ?? []).map((s) => [s.id, s.name])),
		[sites.data],
	);

	const ORDER_ERROR = "La fecha final debe ser igual o posterior a la inicial.";
	const rangeError = !byDate
		? undefined
		: !from || !to
			? "Elige las dos fechas."
			: from > to
				? ORDER_ERROR
				: daysBetween(from, to) > EXPORT_MAX_DAYS
					? `Elige máximo ${EXPORT_MAX_DAYS} días.`
					: undefined;
	const fromError = rangeError && rangeError !== ORDER_ERROR ? rangeError : undefined;
	const toError = rangeError === ORDER_ERROR ? rangeError : undefined;

	const query = toSearch({
		siteId: siteId || undefined,
		unitId: unitId || undefined,
		...(cycle ? { cycleId: cycle.id } : { from, to }),
		statuses: SCOPES[scope],
		sort: "date",
		dir: "asc",
	});
	const data = useQuery({
		queryKey: ["work-orders", "export", query],
		queryFn: () => fetchAll(query),
		enabled: !rangeError && siteId !== "" && !progress.isPending,
		staleTime: 30_000,
	});
	const orders = useMemo(() => sortForExport(data.data?.items ?? []), [data.data]);

	const unitOptions = (units.data ?? [])
		.filter((u) => !siteId || u.siteId === siteId)
		.map((u) => ({ value: u.id, label: u.name }));
	const scopeName = [
		siteNames.get(siteId),
		unitId ? unitOptions.find((u) => u.value === unitId)?.label : "",
	]
		.filter(Boolean)
		.join(" · ");
	const range = cycle ?? { startsOn: from, endsOn: to };
	const period = cycle ? `Ciclo del ${cycleRange(cycle)}` : `Del ${cycleRange(range)}`;
	const fileParts = ["programacion", scopeName, range.startsOn, range.endsOn];

	const run = async (job: () => Promise<void>) => {
		setBusy(true);
		setBuildError(null);
		try {
			await job();
		} catch {
			setBuildError("No se pudo generar el archivo. Intenta de nuevo.");
		} finally {
			setBusy(false);
		}
	};

	const downloadExcel = () =>
		run(async () => {
			const blob = await buildScheduleWorkbook(orders, {
				grouping,
				siteNames,
				title: `Programación ${scopeName} ${period}`,
			});
			download(blob, exportFileName(fileParts, "xlsx"));
		});
	const downloadCsv = () =>
		run(async () => {
			const csv = toCsv(orders.map((o) => exportRow(o, siteNames)));
			download(
				new Blob([csv], { type: "text/csv;charset=utf-8" }),
				exportFileName(fileParts, "csv"),
			);
		});
	const ready = !rangeError && data.isSuccess && orders.length > 0;
	const printTitle = view === "round" ? "Recorrido" : `Programación · ${scopeName}`;
	const viewProps = {
		orders,
		title: printTitle,
		subtitle: period,
		siteNames,
	};

	return (
		<>
			<PageHeader
				title="Exportar programación"
				eyebrow="Programación"
				actions={
					<Link to="/programacion" className={buttonClasses("quiet")}>
						<ArrowLeftIcon aria-hidden="true" size={18} />
						Volver a Programación
					</Link>
				}
			>
				Elige el ciclo y descárgalo en Excel o CSV, o imprímelo en lista o en hojas de recorrido por
				servicio.
			</PageHeader>

			<div className="flex flex-col gap-6 px-4 py-6 md:px-8 print:hidden">
				<section aria-labelledby="exp-filtros" className="flex flex-col gap-4">
					<h2 id="exp-filtros" className="text-base font-semibold">
						Qué exportar
					</h2>
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
						<Select
							label="Sede"
							options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
							value={siteId}
							onChange={(e) => {
								setSiteId(e.target.value);
								setUnitId("");
								setPicked("");
							}}
						/>
						<Select
							label="Ciclo"
							options={[
								...cycles.map((c) => ({ value: c.id, label: cycleRange(c) })),
								{ value: BY_DATE, label: "Por fecha límite" },
							]}
							value={choice}
							onChange={(e) => setPicked(e.target.value)}
						/>
						<Select
							label="Servicio"
							placeholder="Todos"
							options={unitOptions}
							value={unitId}
							onChange={(e) => setUnitId(e.target.value)}
						/>
						{byDate && (
							<>
								<Field
									label="Desde"
									type="date"
									value={from}
									onChange={(e) => setFrom(e.target.value)}
									error={fromError}
								/>
								<Field
									label="Hasta"
									type="date"
									value={to}
									min={from}
									onChange={(e) => setTo(e.target.value)}
									error={toError}
								/>
							</>
						)}
						<Select
							label="Estados"
							options={[
								{ value: "active", label: "Sin canceladas" },
								{ value: "pending", label: "Solo pendientes" },
								{ value: "done", label: "Solo realizadas" },
								{ value: "all", label: "Todos" },
							]}
							value={scope}
							onChange={(e) => setScope(e.target.value as StatusScope)}
						/>
					</div>
					<p className="text-sm text-graphite" aria-live="polite">
						{rangeError
							? "Corrige las fechas para ver cuántas órdenes se exportan."
							: data.isPending
								? "Contando órdenes…"
								: data.isError
									? ""
									: `${formatInteger(orders.length)} ${orders.length === 1 ? "orden" : "órdenes"}. ${period}.`}
					</p>
					{data.data?.truncated && (
						<Message
							tone="caution"
							title={`Se exportan solo las primeras ${formatInteger(EXPORT_MAX_ORDERS)} órdenes`}
						>
							Acorta las fechas o elige un servicio para exportar todo.
						</Message>
					)}
					{data.isError && (
						<Message tone="fail" title="No se pudieron cargar las órdenes">
							{data.error instanceof ApiProblem ? data.error.problem.detail : "Intenta de nuevo."}
						</Message>
					)}
				</section>

				{!rangeError && data.isSuccess && orders.length === 0 ? (
					<EmptyState title="No hay órdenes para exportar">
						Cambia el ciclo, la sede o el estado.
					</EmptyState>
				) : (
					<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
						<section aria-labelledby="exp-hoja" className="surface flex flex-col gap-4 p-4">
							<h2 id="exp-hoja" className="text-base font-semibold">
								Hoja de cálculo
							</h2>
							<Segmented
								legend="Hojas del Excel"
								value={grouping}
								onChange={setGrouping}
								options={[
									{ value: "single", label: "Una con todo" },
									{ value: "unit", label: "Por servicio" },
								]}
							/>
							<p className="text-sm text-graphite">
								Una fila por área, con su estado, el día en que se realizó y su última visita.
							</p>
							<div className="controls mt-auto flex flex-wrap gap-2">
								<Button onClick={downloadExcel} disabled={!ready || busy}>
									<FileXlsIcon aria-hidden="true" size={18} />
									Descargar Excel
								</Button>
								<Button variant="secondary" onClick={downloadCsv} disabled={!ready || busy}>
									<FileCsvIcon aria-hidden="true" size={18} />
									Descargar CSV
								</Button>
							</div>
						</section>

						<section aria-labelledby="exp-pdf" className="surface flex flex-col gap-4 p-4">
							<h2 id="exp-pdf" className="text-base font-semibold">
								Impresión y PDF
							</h2>
							<Segmented
								legend="Vista"
								value={view}
								onChange={setView}
								options={[
									{ value: "list", label: "Lista" },
									{ value: "round", label: "Recorrido" },
								]}
							/>
							<p className="text-sm text-graphite">
								A4 horizontal. Para un PDF, elige «Guardar como PDF» en el cuadro de impresión. El
								recorrido trae una hoja por servicio, con columnas para anotar a mano.
							</p>
							<div className="controls mt-auto">
								<Button variant="secondary" onClick={() => window.print()} disabled={!ready}>
									<PrinterIcon aria-hidden="true" size={18} />
									Imprimir o guardar PDF
								</Button>
							</div>
						</section>
					</div>
				)}

				{buildError && (
					<Message tone="fail" title="No se generó el archivo">
						{buildError}
					</Message>
				)}

				{ready && (
					<section aria-labelledby="exp-vista" className="flex flex-col gap-2">
						<h2 id="exp-vista" className="text-base font-semibold">
							Vista previa de la impresión
						</h2>
						<div
							tabIndex={0}
							role="region"
							aria-label="Hojas de la vista previa"
							className="-mx-4 max-h-[70vh] overflow-auto bg-paper-sunk px-4 py-6 focus-visible:outline-2 focus-visible:outline-ink md:-mx-8 md:px-8"
						>
							<div className="schedule-preview flex flex-col gap-6">
								<PrintViewOf view={view} {...viewProps} />
							</div>
						</div>
					</section>
				)}
			</div>
			{ready &&
				createPortal(
					<div className="schedule-print-root hidden print:block">
						<PrintViewOf view={view} {...viewProps} />
					</div>,
					document.body,
				)}
		</>
	);
}
