import {
	CheckCircleIcon,
	DownloadSimpleIcon,
	FileArrowUpIcon,
	XCircleIcon,
} from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { type ChangeEvent, useId, useMemo, useState } from "react";
import type { Role } from "../../../../shared/auth/roles.ts";
import { formatInteger, formatIsoDay, formatPercent } from "../../../../shared/format.ts";
import { writeBudget } from "../../../../shared/scheduling/plan.ts";
import {
	duplicateOrderErrors,
	mapScheduleHeaders,
	parseScheduleRow,
	SCHEDULE_IMPORT_CHUNK_ROWS,
	SCHEDULE_IMPORT_MAX_ROWS,
	type ScheduleImportRow,
	type ScheduleRowResult,
} from "../../../../shared/scheduling/schedule-import.ts";
import { WORK_ORDER_KIND_LABELS } from "../../../../shared/schemas/scheduling.ts";
import { queryClient } from "../../../auth/session.ts";
import { api, ApiProblem, type ProblemBody } from "../../../lib/api.ts";
import { Button, buttonClasses } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { EmptyState, Message } from "../../../ui/Message.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { Select } from "../../../ui/Select.tsx";
import { download, readRows } from "../../catalog/import/excel.ts";
import { type Crew, type Site, useCatalogList } from "../../catalog/api.ts";
import { PageHeader } from "../../common/PageHeader.tsx";
import { ORDERS_KEY } from "../api.ts";
import { type Batch, BATCHES_KEY } from "../plans/api.ts";
import { buildScheduleTemplate, SCHEDULE_SHEET } from "./excel.ts";

interface PreviewRow extends ScheduleRowResult {
	data: ScheduleImportRow | null;
}

type Stage =
	| { kind: "idle" }
	| { kind: "working"; label: string }
	| { kind: "preview"; file: string; rows: PreviewRow[] }
	| { kind: "done"; batch: Batch }
	| { kind: "failed"; title: string; detail: string };

interface Progress {
	batchId: string | null;
	done: number[];
}

const chunks = <T,>(xs: T[], size: number) =>
	Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));

/** Importación de la programación desde Excel o CSV (§4.2): plantilla, errores por fila y lote. */
export function ScheduleImportPage({ roles }: { roles: Role[] }) {
	const canWrite = roles.some((r) => r === "coordinator" || r === "admin");
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const crews = useCatalogList<Crew>("crews", "/catalog/crews");
	const [siteId, setSiteId] = useState("");
	const [stage, setStage] = useState<Stage>({ kind: "idle" });
	const [filter, setFilter] = useState<"issues" | "all">("issues");
	const [progress, setProgress] = useState<Progress>({ batchId: null, done: [] });
	const [commitError, setCommitError] = useState<string | null>(null);
	const inputId = useId();
	const siteCrews = (crews.data ?? []).filter((c) => c.active && c.siteId === siteId);

	async function getTemplate() {
		download(
			await buildScheduleTemplate(siteCrews.map((c) => c.name)),
			"plantilla-programacion.xlsx",
		);
	}

	async function onFile(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setFilter("issues");
		setProgress({ batchId: null, done: [] });
		setCommitError(null);
		setStage({ kind: "working", label: "Leyendo el archivo…" });
		try {
			const table = await readRows(file, SCHEDULE_SHEET);
			const { map, missing } = mapScheduleHeaders(table[0] ?? []);
			if (missing.length > 0) {
				setStage({
					kind: "failed",
					title: "Faltan columnas obligatorias",
					detail: `El archivo no tiene: ${missing.join(", ")}. Descargue la plantilla y conserve sus encabezados.`,
				});
				return;
			}
			const parsed = table
				.map((cells, i) => ({ cells, row: i + 1 }))
				.slice(1)
				.filter(({ cells }) => cells.some((c) => c.trim() !== ""))
				.map(({ cells, row }) => ({ row, ...parseScheduleRow(cells, map, row) }));
			if (parsed.length === 0) {
				setStage({
					kind: "failed",
					title: "El archivo no tiene filas",
					detail: "Agregue al menos una orden debajo de los encabezados.",
				});
				return;
			}
			if (parsed.length > SCHEDULE_IMPORT_MAX_ROWS) {
				setStage({
					kind: "failed",
					title: "El archivo es demasiado grande",
					detail: `Tiene ${formatInteger(parsed.length)} filas; divídalo en archivos de máximo ${formatInteger(SCHEDULE_IMPORT_MAX_ROWS)}.`,
				});
				return;
			}
			const duplicates = duplicateOrderErrors(parsed.flatMap((p) => (p.data ? [p.data] : [])));
			const results = new Map<number, PreviewRow>();
			const ready: ScheduleImportRow[] = [];
			for (const p of parsed) {
				const dup = duplicates.get(p.row);
				const errors = dup ? [...p.errors, dup] : p.errors;
				if (errors.length > 0 || !p.data)
					results.set(p.row, { row: p.row, assetCode: p.assetCode, errors, data: p.data });
				else ready.push(p.data);
			}
			const parts = chunks(ready, SCHEDULE_IMPORT_CHUNK_ROWS);
			for (const [i, part] of parts.entries()) {
				setStage({
					kind: "working",
					label: `Revisando contra el catálogo: tramo ${i + 1} de ${parts.length}…`,
				});
				const res = await api<{ rows: ScheduleRowResult[] }>("/schedule-imports/validate", {
					method: "POST",
					body: { siteId, rows: part },
				});
				const byRow = new Map(part.map((r) => [r.row, r]));
				for (const r of res.rows) results.set(r.row, { ...r, data: byRow.get(r.row) ?? null });
			}
			setStage({
				kind: "preview",
				file: file.name,
				rows: [...results.values()].sort((a, b) => a.row - b.row),
			});
		} catch (error) {
			setStage({
				kind: "failed",
				title: error instanceof ApiProblem ? error.problem.title : "No se pudo leer el archivo",
				detail:
					error instanceof ApiProblem
						? (error.problem.detail ?? "Intente de nuevo.")
						: "Use un archivo .xlsx guardado desde Excel o un .csv.",
			});
		}
	}

	async function commit(file: string, rows: PreviewRow[]) {
		const data = rows.flatMap((r) => (r.data ? [r.data] : []));
		const parts = chunks(data, SCHEDULE_IMPORT_CHUNK_ROWS);
		let p = progress;
		setCommitError(null);
		try {
			if (!p.batchId) {
				const batch = await api<Batch>("/schedule-batches", {
					method: "POST",
					body: {
						source: "import",
						siteId,
						expectedOrders: data.length,
						expectedChunks: parts.length,
						fileName: file,
					},
				});
				p = { batchId: batch.id, done: [] };
				setProgress(p);
			}
			for (const [index, part] of parts.entries()) {
				if (p.done.includes(index)) continue;
				setStage({
					kind: "working",
					label: `Creando órdenes: tramo ${index + 1} de ${parts.length}…`,
				});
				try {
					await api(`/schedule-batches/${p.batchId}/import-chunks`, {
						method: "POST",
						body: { index, rows: part },
					});
				} catch (e) {
					if (!(e instanceof ApiProblem && e.problem.code === "chunk_already_received")) throw e;
				}
				p = { ...p, done: [...p.done, index] };
				setProgress(p);
			}
			const batch = await api<Batch>(`/schedule-batches/${p.batchId}/activate`, { method: "POST" });
			void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
			void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
			setStage({ kind: "done", batch });
		} catch (error) {
			const problem =
				error instanceof ApiProblem
					? (error.problem as ProblemBody & { rows?: ScheduleRowResult[] })
					: null;
			setCommitError(
				[
					problem?.title ?? "Falló la conexión.",
					...(problem?.rows ?? [])
						.slice(0, 3)
						.flatMap((r) => r.errors.map((e) => `Fila ${r.row}: ${e}`)),
					problem?.detail ?? "",
				]
					.filter(Boolean)
					.join(" "),
			);
			setStage({ kind: "preview", file, rows });
		}
	}

	async function discard() {
		if (progress.batchId)
			await api(`/schedule-batches/${progress.batchId}/discard`, { method: "POST" }).catch(
				() => undefined,
			);
		setProgress({ batchId: null, done: [] });
		setCommitError(null);
		setStage({ kind: "idle" });
		void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
	}

	return (
		<>
			<PageHeader
				title="Importar programación"
				eyebrow="Programación"
				actions={
					<Link to="/programacion/lotes" className={buttonClasses("quiet")}>
						Ver lotes
					</Link>
				}
			>
				Cargue el cronograma desde Excel o CSV. Cada fila se revisa contra el catálogo y nada se
				crea hasta que usted confirme.
			</PageHeader>
			<div className="flex max-w-6xl flex-col gap-6 px-4 py-6 md:px-8">
				{!canWrite ? (
					<Message title="Solo Coordinación importa la programación">
						Pida a la coordinación que cargue el archivo.
					</Message>
				) : (
					<ol className="grid gap-4 md:grid-cols-2">
						<li className="surface flex flex-col gap-3 rounded-md p-5">
							<p className="text-sm font-semibold text-graphite">Paso 1</p>
							<h2 className="font-semibold text-ink">Elija la sede y descargue la plantilla</h2>
							<Select
								label="Sede"
								placeholder="Elija la sede"
								value={siteId}
								onChange={(e) => {
									setSiteId(e.target.value);
									setStage({ kind: "idle" });
								}}
								options={(sites.data ?? [])
									.filter((s) => s.active)
									.map((s) => ({ value: s.id, label: s.name }))}
							/>
							<p className="text-sm text-graphite">
								Trae listas de tipo, prioridad y las cuadrillas de la sede, y una hoja de
								instrucciones.
							</p>
							<div>
								<Button variant="secondary" onClick={() => void getTemplate()} disabled={!siteId}>
									<DownloadSimpleIcon aria-hidden="true" size={18} />
									Descargar plantilla
								</Button>
							</div>
						</li>
						<li className="surface flex flex-col gap-3 rounded-md p-5">
							<p className="text-sm font-semibold text-graphite">Paso 2</p>
							<h2 className="font-semibold text-ink">Cargue el archivo</h2>
							<p className="text-sm text-graphite">
								Excel (.xlsx) o CSV, máximo {formatInteger(SCHEDULE_IMPORT_MAX_ROWS)} filas. Si no
								hay horas, cada orden usa la ventana de su servicio.
							</p>
							<div>
								<label
									htmlFor={inputId}
									className={cx(
										buttonClasses("primary"),
										"cursor-pointer gap-2 has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
										(stage.kind === "working" || !siteId) && "pointer-events-none opacity-45",
									)}
								>
									<FileArrowUpIcon aria-hidden="true" size={18} />
									Elegir archivo
									<input
										id={inputId}
										type="file"
										accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
										className="sr-only"
										onChange={(e) => void onFile(e)}
										disabled={stage.kind === "working" || !siteId}
									/>
								</label>
							</div>
							{!siteId && <p className="text-xs text-graphite">Elija primero la sede.</p>}
						</li>
					</ol>
				)}

				<div aria-live="polite">
					{stage.kind === "working" && (
						<p className="text-sm font-semibold text-ink">{stage.label}</p>
					)}
					{stage.kind === "failed" && (
						<Message tone="fail" title={stage.title}>
							{stage.detail}
						</Message>
					)}
					{stage.kind === "done" && (
						<Message
							tone="ok"
							title={`Se crearon ${formatInteger(stage.batch.workOrderCount)} órdenes`}
							action={
								<div className="flex flex-wrap gap-2">
									<Link to="/programacion" className={buttonClasses("primary")}>
										Ver programación
									</Link>
									<Link to="/programacion/lotes" className={buttonClasses("secondary")}>
										Ver lotes
									</Link>
								</div>
							}
						>
							Aparecieron todas a la vez. Si algo no cuadra, deshaga el lote desde Lotes mientras
							las órdenes no hayan empezado.
						</Message>
					)}
				</div>

				{stage.kind === "preview" && (
					<Preview
						file={stage.file}
						rows={stage.rows}
						filter={filter}
						setFilter={setFilter}
						commitError={commitError}
						progress={progress}
						onCommit={() => void commit(stage.file, stage.rows)}
						onDiscard={() => void discard()}
					/>
				)}
			</div>
		</>
	);
}

const PREVIEW_LIMIT = 500;

function Preview({
	file,
	rows,
	filter,
	setFilter,
	commitError,
	progress,
	onCommit,
	onDiscard,
}: {
	file: string;
	rows: PreviewRow[];
	filter: "issues" | "all";
	setFilter: (f: "issues" | "all") => void;
	commitError: string | null;
	progress: Progress;
	onCommit: () => void;
	onDiscard: () => void;
}) {
	const errors = useMemo(() => rows.filter((r) => r.errors.length > 0), [rows]);
	const ready = rows.length - errors.length;
	const budget = writeBudget(ready);
	const showIssues = filter === "issues" && errors.length > 0;
	const shown = (showIssues ? errors : rows).slice(0, PREVIEW_LIMIT);
	const total = showIssues ? errors.length : rows.length;

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h2 className="font-semibold text-ink">Revisión de «{file}»</h2>
				<p className="text-sm text-graphite">{formatInteger(rows.length)} filas leídas.</p>
			</div>
			<dl className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-rule bg-rule">
				<div className="flex flex-col gap-1 bg-paper p-4">
					<dt className="flex items-center gap-1.5 text-sm text-graphite">
						<CheckCircleIcon aria-hidden="true" size={16} className="text-ok" />
						Listas
					</dt>
					<dd className="text-2xl font-semibold tabular-nums">{formatInteger(ready)}</dd>
				</div>
				<div className="flex flex-col gap-1 bg-paper p-4">
					<dt className="flex items-center gap-1.5 text-sm text-graphite">
						<XCircleIcon aria-hidden="true" size={16} className="text-fail" />
						Con errores
					</dt>
					<dd className="text-2xl font-semibold tabular-nums">{formatInteger(errors.length)}</dd>
				</div>
				<div className="flex flex-col gap-1 bg-paper p-4">
					<dt className="text-sm text-graphite">Escrituras en D1</dt>
					<dd className="text-2xl font-semibold tabular-nums">{formatInteger(budget.writes)}</dd>
					<dd className="text-xs text-graphite">
						{formatPercent(budget.writes / budget.quota)} del cupo diario
					</dd>
				</div>
			</dl>

			{errors.length > 0 ? (
				<Message
					tone="caution"
					title={`Corrija ${formatInteger(errors.length)} ${errors.length === 1 ? "fila" : "filas"} y vuelva a cargar el archivo`}
				>
					No se crea ninguna orden mientras haya errores, para que la programación no quede a
					medias.
				</Message>
			) : budget.blocked ? (
				<Message tone="fail" title="El archivo es demasiado grande para un lote">
					Escribiría unas {formatInteger(budget.writes)} filas y el máximo por lote es{" "}
					{formatInteger(budget.limit)}. Divídalo en varios archivos.
				</Message>
			) : commitError ? (
				<Message
					tone="fail"
					title="El lote no se activó"
					action={
						<div className="flex flex-wrap gap-2">
							<Button onClick={onCommit}>Reintentar</Button>
							{progress.batchId && (
								<Button variant="secondary" onClick={onDiscard}>
									Descartar lote
								</Button>
							)}
						</div>
					}
				>
					{commitError} Nada aparece en la programación hasta que lleguen todos los tramos.
				</Message>
			) : (
				<div className="flex flex-wrap items-center gap-3">
					<Button onClick={onCommit}>
						Crear {formatInteger(ready)} {ready === 1 ? "orden" : "órdenes"}
					</Button>
					<p className="text-sm text-graphite">Quedan en un lote que se puede deshacer.</p>
				</div>
			)}

			{errors.length > 0 && (
				<div className="w-fit">
					<Segmented
						legend="Mostrar"
						value={filter}
						onChange={setFilter}
						options={[
							{ value: "issues", label: "Con errores" },
							{ value: "all", label: "Todas" },
						]}
					/>
				</div>
			)}

			{shown.length === 0 ? (
				<EmptyState title="Sin filas para mostrar">
					Cambie el filtro para ver todas las filas.
				</EmptyState>
			) : (
				<>
					<ul className="flex flex-col border-t border-ink lg:hidden">
						{shown.map((r) => (
							<li key={r.row} className="flex flex-col gap-1.5 border-b border-rule py-3 text-sm">
								<div className="flex flex-wrap items-baseline justify-between gap-2">
									<span className="font-mono font-semibold">
										Fila {r.row} · {r.assetCode || "—"}
									</span>
									<RowState ok={r.errors.length === 0} />
								</div>
								{r.data && (
									<span className="text-graphite">
										{formatIsoDay(r.data.date)} · {WORK_ORDER_KIND_LABELS[r.data.kind]}
										{r.unitName ? ` · ${r.unitName}` : ""}
									</span>
								)}
								{r.errors.length > 0 && (
									<ul className="flex list-disc flex-col gap-1 pl-5">
										{r.errors.map((e) => (
											<li key={e}>{e}</li>
										))}
									</ul>
								)}
							</li>
						))}
					</ul>
					<div
						className="hidden overflow-x-auto lg:block"
						tabIndex={0}
						role="region"
						aria-label="Resultado por fila"
					>
						<table className="w-full border-collapse text-left text-sm">
							<caption className="sr-only">Resultado por fila</caption>
							<thead>
								<tr className="border-b border-ink text-xs font-semibold tracking-wide text-graphite uppercase">
									<th scope="col" className="py-2 pr-4">
										Fila
									</th>
									<th scope="col" className="py-2 pr-4">
										Activo
									</th>
									<th scope="col" className="py-2 pr-4">
										Fecha
									</th>
									<th scope="col" className="py-2 pr-4">
										Tipo
									</th>
									<th scope="col" className="py-2 pr-4">
										Cuadrilla
									</th>
									<th scope="col" className="py-2">
										Resultado
									</th>
								</tr>
							</thead>
							<tbody>
								{shown.map((r) => (
									<tr key={r.row} className="border-b border-rule align-top">
										<td className="py-3 pr-4 font-mono tabular-nums">{r.row}</td>
										<td className="py-3 pr-4">
											<span className="font-mono whitespace-nowrap">{r.assetCode || "—"}</span>
											{r.unitName && (
												<span className="block text-xs text-graphite">{r.unitName}</span>
											)}
										</td>
										<td className="py-3 pr-4 tabular-nums">
											{r.data ? formatIsoDay(r.data.date) : "—"}
										</td>
										<td className="py-3 pr-4">
											{r.data ? WORK_ORDER_KIND_LABELS[r.data.kind] : "—"}
										</td>
										<td className="py-3 pr-4">{r.crewName ?? (r.data?.crew || "Sin asignar")}</td>
										<td className="py-3">
											{r.errors.length > 0 ? (
												<ul className="flex flex-col gap-1">
													{r.errors.map((e) => (
														<li key={e} className="flex items-start gap-1.5">
															<XCircleIcon
																aria-hidden="true"
																size={16}
																weight="fill"
																className="mt-0.5 shrink-0 text-fail"
															/>
															<span>
																Fila {r.row}: {e}
															</span>
														</li>
													))}
												</ul>
											) : (
												<RowState ok />
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>
			)}
			{total > PREVIEW_LIMIT && (
				<p className="text-sm text-graphite">
					Se muestran las primeras {formatInteger(PREVIEW_LIMIT)} de {formatInteger(total)} filas.
				</p>
			)}
		</div>
	);
}

function RowState({ ok }: { ok: boolean }) {
	return ok ? (
		<span className="inline-flex items-center gap-1.5 font-semibold text-ok">
			<CheckCircleIcon aria-hidden="true" size={16} />
			Lista
		</span>
	) : (
		<span className="inline-flex items-center gap-1.5 font-semibold text-fail">
			<XCircleIcon aria-hidden="true" size={16} weight="fill" />
			Con errores
		</span>
	);
}
