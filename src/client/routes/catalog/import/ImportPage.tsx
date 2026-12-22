import {
	ArrowLeftIcon,
	CheckCircleIcon,
	DownloadSimpleIcon,
	FileArrowUpIcon,
	MinusCircleIcon,
	PencilSimpleIcon,
	PlusCircleIcon,
	XCircleIcon,
} from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { type ChangeEvent, useId, useMemo, useState } from "react";
import type { Role } from "../../../../shared/auth/roles.ts";
import {
	type AssetImportRow,
	duplicateCodeErrors,
	IMPORT_CHUNK_ROWS,
	IMPORT_MAX_ROWS,
	type ImportAction,
	type ImportRowResult,
	importOrder,
	mapHeaders,
	parseAssetRow,
} from "../../../../shared/catalog-import.ts";
import { formatInteger } from "../../../../shared/format.ts";
import { queryClient } from "../../../auth/session.ts";
import { api, ApiProblem, type ProblemBody } from "../../../lib/api.ts";
import { Button, buttonClasses } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { Message } from "../../../ui/Message.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { type AssetType, type Site, type Unit, useCatalogList } from "../api.ts";
import { buildTemplate, download, readRows } from "./excel.ts";

interface PreviewRow extends ImportRowResult {
	data: AssetImportRow | null;
}

type Stage =
	| { kind: "idle" }
	| { kind: "working"; label: string }
	| { kind: "preview"; file: string; rows: PreviewRow[] }
	| { kind: "done"; created: number; updated: number; unchanged: number }
	| { kind: "failed"; title: string; detail: string };

const ACTIONS: Record<
	ImportAction,
	{ label: string; total: string; Icon: typeof CheckCircleIcon; className: string }
> = {
	create: { label: "Nuevo", total: "Nuevos", Icon: PlusCircleIcon, className: "text-brand" },
	update: {
		label: "Se actualiza",
		total: "Se actualizan",
		Icon: PencilSimpleIcon,
		className: "text-ink",
	},
	unchanged: {
		label: "Sin cambios",
		total: "Sin cambios",
		Icon: MinusCircleIcon,
		className: "text-graphite",
	},
	error: { label: "Con errores", total: "Con errores", Icon: XCircleIcon, className: "text-fail" },
};

const chunks = <T,>(xs: T[], size: number) =>
	Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));

/** Habitaciones del archivo a las que apuntan los equipos de un tramo. */
function fileRoomsFor(chunk: AssetImportRow[], rooms: Map<string, string>) {
	const out = new Map<string, string>();
	for (const r of chunk) {
		const site = r.room ? rooms.get(r.room) : undefined;
		if (r.room && site !== undefined) out.set(r.room, site);
	}
	return [...out].map(([code, site]) => ({ code, site }));
}

/** Importación de activos desde Excel o CSV (§4.1): plantilla, previsualización y confirmación. */
export function ImportPage({ roles }: { roles: Role[] }) {
	const isAdmin = roles.includes("admin");
	const types = useCatalogList<AssetType>("asset-types", "/catalog/asset-types");
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const [stage, setStage] = useState<Stage>({ kind: "idle" });
	const [filter, setFilter] = useState<"issues" | "all">("issues");
	const inputId = useId();

	const listsReady = types.data && sites.data && units.data;

	async function getTemplate() {
		if (!types.data || !sites.data || !units.data) return;
		const unitList = units.data;
		const blob = await buildTemplate({
			roomTypes: types.data.filter((t) => t.class === "room").map((t) => t.name),
			equipmentTypes: types.data.filter((t) => t.class === "equipment").map((t) => t.name),
			sites: sites.data.map((s) => ({
				name: s.name,
				units: unitList.filter((u) => u.siteId === s.id).map((u) => u.name),
			})),
		});
		download(blob, "plantilla-activos.xlsx");
	}

	async function onFile(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setFilter("issues");
		setStage({ kind: "working", label: "Leyendo el archivo…" });
		try {
			const table = await readRows(file);
			const { map, missing } = mapHeaders(table[0] ?? []);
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
				.map(({ cells, row }) => parseAssetRow(cells, map, row));
			if (parsed.length === 0) {
				setStage({
					kind: "failed",
					title: "El archivo no tiene filas",
					detail: "Agregue al menos un activo debajo de los encabezados.",
				});
				return;
			}
			if (parsed.length > IMPORT_MAX_ROWS) {
				setStage({
					kind: "failed",
					title: "El archivo es demasiado grande",
					detail: `Tiene ${formatInteger(parsed.length)} filas; divídalo en archivos de máximo ${formatInteger(IMPORT_MAX_ROWS)}.`,
				});
				return;
			}
			const duplicates = duplicateCodeErrors(parsed.map((p) => p.data));
			const results = new Map<number, PreviewRow>();
			const ready: AssetImportRow[] = [];
			for (const p of parsed) {
				const dup = duplicates.get(p.data.row);
				const errors = dup ? [...p.errors, dup] : p.errors;
				if (errors.length > 0) {
					results.set(p.data.row, {
						row: p.data.row,
						code: p.data.code,
						action: "error",
						errors,
						data: p.data,
					});
				} else ready.push(p.data);
			}
			const rooms = new Map(ready.filter((r) => r.class === "room").map((r) => [r.code, r.site]));
			const batches = chunks(importOrder(ready), IMPORT_CHUNK_ROWS);
			for (const [i, batch] of batches.entries()) {
				setStage({
					kind: "working",
					label: `Validando contra el catálogo: tramo ${i + 1} de ${batches.length}…`,
				});
				const res = await api<{ rows: ImportRowResult[] }>("/catalog/assets/import/validate", {
					method: "POST",
					body: { rows: batch, fileRooms: fileRoomsFor(batch, rooms) },
				});
				const byRow = new Map(batch.map((r) => [r.row, r]));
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

	async function commit(rows: PreviewRow[]) {
		const writable = importOrder(
			rows
				.filter((r) => r.action === "create" || r.action === "update")
				.flatMap((r) => (r.data ? [r.data] : [])),
		);
		// Las habitaciones se guardan antes que los equipos que apuntan a ellas.
		const batches = [
			...chunks(
				writable.filter((r) => r.class === "room"),
				IMPORT_CHUNK_ROWS,
			),
			...chunks(
				writable.filter((r) => r.class !== "room"),
				IMPORT_CHUNK_ROWS,
			),
		];
		const total = {
			created: 0,
			updated: 0,
			unchanged: rows.filter((r) => r.action === "unchanged").length,
		};
		try {
			for (const [i, batch] of batches.entries()) {
				setStage({ kind: "working", label: `Importando: tramo ${i + 1} de ${batches.length}…` });
				const res = await api<{ created: number; updated: number }>(
					"/catalog/assets/import/commit",
					{
						method: "POST",
						body: { rows: batch },
					},
				);
				total.created += res.created;
				total.updated += res.updated;
			}
			await queryClient.invalidateQueries({ queryKey: ["catalog"] });
			setStage({ kind: "done", ...total });
		} catch (error) {
			const problem =
				error instanceof ApiProblem
					? (error.problem as ProblemBody & { rows?: ImportRowResult[] })
					: null;
			await queryClient.invalidateQueries({ queryKey: ["catalog"] });
			setStage({
				kind: "failed",
				title: problem?.title ?? "La importación se interrumpió",
				detail: [
					...(problem?.rows ?? [])
						.filter((r) => r.action === "error")
						.slice(0, 3)
						.flatMap((r) => r.errors.map((e) => `Fila ${r.row}: ${e}`)),
					total.created + total.updated > 0
						? `Se alcanzaron a guardar ${formatInteger(total.created + total.updated)} activos.`
						: "",
					"Vuelva a cargar el archivo: lo ya importado aparecerá «Sin cambios».",
				]
					.filter(Boolean)
					.join(" "),
			});
		}
	}

	return (
		<section aria-labelledby="importar-titulo" className="flex max-w-5xl flex-col gap-6">
			<div className="flex flex-col gap-2">
				<Link
					to="/catalogo/activos"
					className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-brand"
				>
					<ArrowLeftIcon aria-hidden="true" size={16} />
					Volver a Activos
				</Link>
				<h2 id="importar-titulo" className="text-xl font-semibold text-ink">
					Importar activos desde Excel
				</h2>
				<p className="max-w-prose text-sm text-graphite">
					Cargue habitaciones y equipos en bloque. Primero se revisa cada fila contra el catálogo;
					nada se guarda hasta que usted confirme. Si un código ya existe, la fila actualiza ese
					activo.
				</p>
			</div>

			{!isAdmin ? (
				<Message tone="info" title="Solo el Administrador importa activos">
					Pida al Administrador que cargue el archivo.
				</Message>
			) : (
				<ol className="grid gap-4 md:grid-cols-2">
					<li className="surface flex flex-col gap-3 rounded-md p-5">
						<p className="text-sm font-semibold text-graphite">Paso 1</p>
						<h3 className="font-semibold text-ink">Descargue la plantilla</h3>
						<p className="text-sm text-graphite">
							Trae listas desplegables con los tipos, sedes y servicios actuales, y una hoja de
							instrucciones.
						</p>
						<div className="controls">
							<Button variant="secondary" onClick={() => void getTemplate()} disabled={!listsReady}>
								<DownloadSimpleIcon aria-hidden="true" size={18} />
								Descargar plantilla
							</Button>
						</div>
					</li>
					<li className="surface flex flex-col gap-3 rounded-md p-5">
						<p className="text-sm font-semibold text-graphite">Paso 2</p>
						<h3 className="font-semibold text-ink">Cargue el archivo</h3>
						<p className="text-sm text-graphite">
							Excel (.xlsx) o CSV, máximo {formatInteger(IMPORT_MAX_ROWS)} filas.
						</p>
						<div className="controls">
							<label
								htmlFor={inputId}
								className={cx(
									buttonClasses("primary"),
									"cursor-pointer gap-2 has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
									stage.kind === "working" && "pointer-events-none opacity-45",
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
									disabled={stage.kind === "working"}
								/>
							</label>
						</div>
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
						title="Importación terminada"
						action={
							<Link to="/catalogo/activos" className={buttonClasses("secondary")}>
								Ver activos
							</Link>
						}
					>
						{formatInteger(stage.created)} nuevos, {formatInteger(stage.updated)} actualizados y{" "}
						{formatInteger(stage.unchanged)} sin cambios. Quedó registrado en la bitácora.
					</Message>
				)}
			</div>

			{stage.kind === "preview" && (
				<Preview
					file={stage.file}
					rows={stage.rows}
					filter={filter}
					setFilter={setFilter}
					onCommit={() => void commit(stage.rows)}
				/>
			)}
		</section>
	);
}

const PREVIEW_LIMIT = 500;

function Preview({
	file,
	rows,
	filter,
	setFilter,
	onCommit,
}: {
	file: string;
	rows: PreviewRow[];
	filter: "issues" | "all";
	setFilter: (f: "issues" | "all") => void;
	onCommit: () => void;
}) {
	const counts = useMemo(() => {
		const c: Record<ImportAction, number> = { create: 0, update: 0, unchanged: 0, error: 0 };
		for (const r of rows) c[r.action]++;
		return c;
	}, [rows]);
	const writable = counts.create + counts.update;
	const shown = (
		filter === "issues" && counts.error > 0 ? rows.filter((r) => r.action === "error") : rows
	).slice(0, PREVIEW_LIMIT);
	const total = filter === "issues" && counts.error > 0 ? counts.error : rows.length;

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h3 className="font-semibold text-ink">Revisión de «{file}»</h3>
				<p className="text-sm text-graphite">{formatInteger(rows.length)} filas leídas.</p>
			</div>
			<dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule md:grid-cols-4">
				{(["create", "update", "unchanged", "error"] as const).map((a) => {
					const { total: label, Icon, className } = ACTIONS[a];
					return (
						<div key={a} className="flex flex-col gap-1 bg-paper p-4">
							<dt className="flex items-center gap-1.5 text-sm text-graphite">
								<Icon aria-hidden="true" size={16} className={className} />
								{label}
							</dt>
							<dd className="text-2xl font-semibold text-ink tabular-nums">
								{formatInteger(counts[a])}
							</dd>
						</div>
					);
				})}
			</dl>

			{counts.error > 0 ? (
				<Message
					tone="caution"
					title={`Corrija ${formatInteger(counts.error)} ${counts.error === 1 ? "fila" : "filas"} y vuelva a cargar el archivo`}
				>
					No se importa nada mientras haya errores, para que el catálogo no quede a medias.
				</Message>
			) : writable === 0 ? (
				<Message tone="info" title="No hay nada que importar">
					Todas las filas coinciden con el catálogo actual.
				</Message>
			) : (
				<div className="controls flex flex-wrap items-center gap-3">
					<Button onClick={onCommit}>
						Importar {formatInteger(writable)} {writable === 1 ? "activo" : "activos"}
					</Button>
					<p className="text-sm text-graphite">
						{formatInteger(counts.create)} nuevos y {formatInteger(counts.update)} actualizados.
					</p>
				</div>
			)}

			{counts.error > 0 && (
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

			<ul className="flex flex-col border-t border-ink md:hidden">
				{shown.map((r) => {
					const { label, Icon, className } = ACTIONS[r.action];
					return (
						<li key={r.row} className="flex flex-col gap-1.5 border-b border-rule py-3 text-sm">
							<div className="flex flex-wrap items-baseline justify-between gap-2">
								<span className="font-mono font-semibold">
									Fila {r.row} · {r.code || "—"}
								</span>
								<span className={cx("inline-flex items-center gap-1.5 font-semibold", className)}>
									<Icon
										aria-hidden="true"
										size={16}
										weight={r.action === "error" ? "fill" : "regular"}
									/>
									{label}
								</span>
							</div>
							{r.data?.name && <span className="text-graphite">{r.data.name}</span>}
							{r.errors.length > 0 && (
								<ul className="flex list-disc flex-col gap-1 pl-5">
									{r.errors.map((e) => (
										<li key={e}>{e}</li>
									))}
								</ul>
							)}
						</li>
					);
				})}
			</ul>
			<div className="surface table-panel hidden overflow-x-auto md:block">
				<table className="w-full border-collapse text-left text-sm">
					<caption className="sr-only">Resultado por fila</caption>
					<thead>
						<tr className="border-b border-ink text-xs font-semibold tracking-wide text-graphite uppercase">
							<th scope="col" className="py-2 pr-4">
								Fila
							</th>
							<th scope="col" className="py-2 pr-4">
								Código
							</th>
							<th scope="col" className="py-2 pr-4">
								Nombre
							</th>
							<th scope="col" className="py-2 pr-4">
								Resultado
							</th>
							<th scope="col" className="py-2">
								Detalle
							</th>
						</tr>
					</thead>
					<tbody>
						{shown.map((r) => {
							const { label, Icon, className } = ACTIONS[r.action];
							return (
								<tr key={r.row} className="border-b border-rule align-top">
									<td className="py-3 pr-4 font-mono tabular-nums">{r.row}</td>
									<td className="py-3 pr-4 font-mono whitespace-nowrap">{r.code || "—"}</td>
									<td className="py-3 pr-4">{r.data?.name || "—"}</td>
									<td className="py-3 pr-4 whitespace-nowrap">
										<span
											className={cx("inline-flex items-center gap-1.5 font-semibold", className)}
										>
											<Icon
												aria-hidden="true"
												size={16}
												weight={r.action === "error" ? "fill" : "regular"}
											/>
											{label}
										</span>
									</td>
									<td className="py-3">
										{r.errors.length > 0 ? (
											<ul className="flex flex-col gap-1">
												{r.errors.map((e) => (
													<li key={e}>
														Fila {r.row}: {e}
													</li>
												))}
											</ul>
										) : (
											<span className="text-graphite">—</span>
										)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
			{total > PREVIEW_LIMIT && (
				<p className="text-sm text-graphite">
					Se muestran las primeras {formatInteger(PREVIEW_LIMIT)} de {formatInteger(total)} filas.
				</p>
			)}
		</div>
	);
}
