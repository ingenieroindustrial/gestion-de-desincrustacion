import {
	ArchiveIcon,
	ArrowCounterClockwiseIcon,
	PencilSimpleIcon,
	PlusIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Field, TextArea } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { Checkbox, Select } from "../../ui/Select.tsx";
import { bogotaDate, fromBogotaDate } from "./format.ts";

export interface Option {
	value: string;
	label: string;
}

type Base = { name: string; label: string; hint?: string; visible?: (v: FormValues) => boolean };
export type FieldDef = Base &
	(
		| { kind: "text"; optional?: boolean; mono?: boolean }
		| { kind: "number"; optional?: boolean; suffix?: string }
		| { kind: "select"; options: Option[]; optional?: boolean; placeholder?: string }
		| { kind: "checkbox" }
		| { kind: "time" }
		| { kind: "date"; optional?: boolean }
		| { kind: "days" }
		/** Una lista de textos, uno por línea. */
		| { kind: "lines"; rows?: number }
	);

export type FormValues = Record<string, string | boolean>;

/** Valores que se envían al crear sin mostrarse; pueden depender de lo elegido en el formulario. */
export type FixedValues =
	| Record<string, unknown>
	| ((values: FormValues) => Record<string, unknown>);

export interface Column<T> {
	header: string;
	cell: (row: T) => ReactNode;
	className?: string;
}

const DAYS = [
	["1", "Lun"],
	["2", "Mar"],
	["3", "Mié"],
	["4", "Jue"],
	["5", "Vie"],
	["6", "Sáb"],
	["7", "Dom"],
] as const;

/** Valores del formulario a partir de una fila (o de los valores por defecto al crear). */
export function toForm(fields: FieldDef[], row: Record<string, unknown>): FormValues {
	const out: FormValues = {};
	for (const f of fields) {
		const v = row[f.name];
		if (f.kind === "checkbox") out[f.name] = v === true;
		else if (f.kind === "date") out[f.name] = typeof v === "string" ? bogotaDate(v) : "";
		else if (f.kind === "lines") out[f.name] = Array.isArray(v) ? v.join("\n") : "";
		else out[f.name] = typeof v === "string" || typeof v === "number" ? String(v) : "";
	}
	return out;
}

/** Cuerpo para la API. Al editar, solo viajan los campos que cambiaron. */
export function toBody(fields: FieldDef[], values: FormValues, initial: FormValues | null) {
	const body: Record<string, unknown> = {};
	for (const f of fields) {
		if (f.visible && !f.visible(values)) {
			if (!initial) continue;
			// Un campo que deja de aplicar se limpia (p. ej. el área donde está un equipo).
			if (initial[f.name] !== "" && initial[f.name] !== false) body[f.name] = null;
			continue;
		}
		const raw = values[f.name];
		if (initial && raw === initial[f.name]) continue;
		const text = typeof raw === "string" ? raw.trim() : "";
		switch (f.kind) {
			case "checkbox":
				body[f.name] = raw === true;
				break;
			case "number":
				body[f.name] =
					text === "" ? (f.optional ? null : undefined) : Number(text.replace(",", "."));
				break;
			case "date":
				body[f.name] = text === "" ? (f.optional ? null : undefined) : fromBogotaDate(text);
				break;
			case "select":
				body[f.name] = text === "" ? (f.optional ? null : undefined) : text;
				break;
			case "lines":
				body[f.name] = text
					.split("\n")
					.map((line) => line.trim())
					.filter(Boolean);
				break;
			case "text":
				if (text === "" && !initial && f.optional) break;
				body[f.name] = text;
				break;
			default:
				body[f.name] = text;
		}
	}
	return body;
}

function FormField({
	field,
	values,
	set,
	error,
}: {
	field: FieldDef;
	values: FormValues;
	set: (name: string, value: string | boolean) => void;
	error: string | undefined;
}) {
	const groupId = useId();
	const value = values[field.name];
	switch (field.kind) {
		case "checkbox":
			return (
				<Checkbox
					label={field.label}
					hint={field.hint}
					checked={value === true}
					onChange={(v) => set(field.name, v)}
				/>
			);
		case "select":
			return (
				<Select
					label={field.label}
					options={field.options}
					value={String(value ?? "")}
					onChange={(e) => set(field.name, e.target.value)}
					placeholder={field.placeholder ?? (field.optional ? "Sin asignar" : "Elige una opción")}
					hint={field.hint}
					error={error}
				/>
			);
		case "lines":
			return (
				<TextArea
					label={field.label}
					rows={field.rows ?? 8}
					value={String(value ?? "")}
					onChange={(e) => set(field.name, e.target.value)}
					hint={field.hint}
					error={error}
				/>
			);
		case "days": {
			const selected = new Set(String(value).split(",").filter(Boolean));
			return (
				<fieldset aria-describedby={error ? `${groupId}-e` : undefined}>
					<legend className="mb-1.5 text-sm font-semibold">{field.label}</legend>
					<div className="flex flex-wrap gap-1">
						{DAYS.map(([d, label]) => (
							<label
								key={d}
								className={cx(
									"flex min-h-9 min-w-11 cursor-pointer items-center justify-center rounded-sm border px-2 text-sm font-semibold",
									"has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
									selected.has(d) ? "border-ink bg-ink text-paper" : "border-control text-graphite",
								)}
							>
								<input
									type="checkbox"
									className="sr-only"
									checked={selected.has(d)}
									onChange={(e) => {
										const next = new Set(selected);
										if (e.target.checked) next.add(d);
										else next.delete(d);
										set(field.name, [...next].sort((a, b) => Number(a) - Number(b)).join(","));
									}}
								/>
								{label}
							</label>
						))}
					</div>
					{error && (
						<p id={`${groupId}-e`} role="alert" className="mt-1 text-xs font-semibold text-fail">
							{error}
						</p>
					)}
				</fieldset>
			);
		}
		default:
			return (
				<Field
					label={field.label}
					type={field.kind === "date" ? "date" : "text"}
					{...(field.kind === "time"
						? {
								inputMode: "numeric" as const,
								placeholder: "HH:MM",
								maxLength: 5,
								className: "[&_input]:font-mono",
							}
						: {})}
					{...(field.kind === "number" ? { inputMode: "numeric" as const } : {})}
					{...(field.kind === "number" && field.suffix ? { suffix: field.suffix } : {})}
					{...(field.kind === "text" && field.mono ? { className: "[&_input]:font-mono" } : {})}
					value={String(value ?? "")}
					onChange={(e) => set(field.name, e.target.value)}
					hint={field.hint}
					error={error}
					autoComplete="off"
				/>
			);
	}
}

/** Formulario de alta o edición, junto a la tabla o, con `bare`, dentro de un diálogo que ya trae el título. */
export function ResourceForm<T extends { id: string }>({
	title,
	path,
	fields,
	initialRow,
	editing,
	onClose,
	onSaved,
	extra,
	fixed,
	bare = false,
}: {
	title: string;
	bare?: boolean;
	path: string;
	fixed?: FixedValues | undefined;
	fields: FieldDef[];
	initialRow: Record<string, unknown>;
	editing: T | null;
	onClose: () => void;
	onSaved: (row: T) => void;
	extra?: ReactNode;
}) {
	const headingId = useId();
	const [initial] = useState(() => toForm(fields, initialRow));
	const [values, setValues] = useState<FormValues>(initial);
	const save = useMutation({
		mutationFn: () =>
			api<T>(editing ? `${path}/${editing.id}` : path, {
				method: editing ? "PATCH" : "POST",
				body: {
					...(editing ? {} : typeof fixed === "function" ? fixed(values) : fixed),
					...toBody(fields, values, editing ? initial : null),
				},
			}),
		onSuccess: async (row) => {
			await queryClient.invalidateQueries({ queryKey: ["catalog"] });
			onSaved(row);
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	const known = new Set(fields.map((f) => f.name));
	const orphanErrors = Object.entries(problem?.problem.errors ?? {}).filter(([k]) => !known.has(k));

	function submit(e: FormEvent) {
		e.preventDefault();
		save.mutate();
	}

	return (
		<form
			onSubmit={submit}
			noValidate
			aria-labelledby={headingId}
			className={cx("flex flex-col gap-4", !bare && "surface p-5")}
		>
			<h3 id={headingId} className={bare ? "sr-only" : "text-lg font-semibold"}>
				{title}
			</h3>
			<div className="grid gap-4 sm:grid-cols-2">
				{fields
					.filter((f) => !f.visible || f.visible(values))
					.map((f) => (
						<div
							key={f.name}
							className={
								f.kind === "checkbox" || f.kind === "days" || f.kind === "lines"
									? "sm:col-span-2"
									: undefined
							}
						>
							<FormField
								field={f}
								values={values}
								set={(name, value) => setValues((v) => ({ ...v, [name]: value }))}
								error={problem?.fieldError(f.name)}
							/>
						</div>
					))}
			</div>
			{extra}
			{problem && (!problem.problem.errors || orphanErrors.length > 0) && (
				<Message tone="fail" title={problem.problem.title}>
					{orphanErrors.length > 0
						? orphanErrors.map(([, m]) => m.join(" ")).join(" ")
						: problem.problem.detail}
				</Message>
			)}
			<div className="controls flex flex-wrap gap-2">
				<Button type="submit" disabled={save.isPending}>
					{save.isPending ? "Guardando…" : editing ? "Guardar cambios" : "Crear"}
				</Button>
				<Button variant="quiet" onClick={onClose}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}

/**
 * Sección del catálogo: tabla de registros con alta, edición, archivo y
 * restauración. La API valida permisos y alcance; aquí solo se ocultan las
 * acciones que el rol no tiene.
 */
export function ResourceSection<T extends { id: string; active: boolean }>({
	title,
	noun,
	description,
	path,
	queryKey,
	search = "",
	columns,
	fields,
	defaults = {},
	canWrite,
	rowName,
	toolbar,
	rowActions,
	editExtra,
	fixedOnCreate,
}: {
	fixedOnCreate?: FixedValues;
	title: string;
	/** Sustantivo en singular para botones y avisos: «sede», «activo». */
	noun: string;
	description?: ReactNode;
	path: string;
	queryKey: string;
	search?: string;
	columns: Column<T>[];
	fields: FieldDef[] | ((editing: T | null) => FieldDef[]);
	defaults?: Record<string, unknown>;
	canWrite: boolean;
	rowName: (row: T) => string;
	toolbar?: ReactNode;
	rowActions?: (row: T) => ReactNode;
	editExtra?: (row: T) => ReactNode;
}) {
	const headingId = useId();
	const [showArchived, setShowArchived] = useState(false);
	const [editing, setEditing] = useState<T | "new" | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const qs = [search, showArchived ? "includeArchived=1" : ""].filter(Boolean).join("&");
	const list = useQuery({
		queryKey: ["catalog", queryKey, qs],
		queryFn: () => api<T[]>(`${path}${qs ? `?${qs}` : ""}`),
	});
	const toggle = useMutation({
		mutationFn: (row: T) =>
			api<T>(`${path}/${row.id}/${row.active ? "archive" : "restore"}`, { method: "POST" }),
		onSuccess: async (row) => {
			setNotice(`Se ${row.active ? "restauró" : "archivó"} «${rowName(row)}».`);
			await queryClient.invalidateQueries({ queryKey: ["catalog"] });
		},
	});
	const rows = list.data ?? [];

	return (
		<section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="min-w-0">
					<h2 id={headingId} className="text-lg font-semibold">
						{title}
					</h2>
					{description && <p className="max-w-prose text-sm text-graphite">{description}</p>}
				</div>
				<div className="controls flex flex-wrap items-center gap-3">
					{toolbar}
					<Checkbox label="Mostrar archivados" checked={showArchived} onChange={setShowArchived} />
					{canWrite && (
						<Button
							variant="secondary"
							icon={<PlusIcon size={16} />}
							onClick={() => {
								setNotice(null);
								setEditing("new");
							}}
						>
							{`Agregar ${noun}`}
						</Button>
					)}
				</div>
			</div>

			{editing && (
				<ResourceForm<T>
					key={editing === "new" ? "new" : editing.id}
					title={editing === "new" ? `Agregar ${noun}` : `Editar ${rowName(editing)}`}
					path={path}
					fields={
						typeof fields === "function" ? fields(editing === "new" ? null : editing) : fields
					}
					initialRow={editing === "new" ? defaults : (editing as Record<string, unknown>)}
					editing={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
					onSaved={(row) => {
						setEditing(null);
						setNotice(`Se guardó «${rowName(row)}».`);
					}}
					extra={editing !== "new" ? editExtra?.(editing) : undefined}
					fixed={fixedOnCreate}
				/>
			)}
			{notice && (
				<Message
					tone="ok"
					title={notice}
					action={
						<Button variant="quiet" onClick={() => setNotice(null)}>
							Cerrar
						</Button>
					}
				/>
			)}
			{toggle.error instanceof ApiProblem && (
				<Message tone="fail" title={toggle.error.problem.title}>
					{toggle.error.problem.detail}
				</Message>
			)}
			{list.error && (
				<Message tone="fail" title={`No se pudo cargar: ${title.toLowerCase()}`}>
					{list.error instanceof ApiProblem ? list.error.problem.detail : "Intenta de nuevo."}
				</Message>
			)}
			{list.isPending && <p className="text-sm text-graphite">Cargando…</p>}
			{list.data && rows.length === 0 && (
				<EmptyState title={`Aún no hay registros en ${title.toLowerCase()}`}>
					{canWrite
						? `Usa «Agregar ${noun}» para crear el primero.`
						: "Pide al Administrador que los cree."}
				</EmptyState>
			)}
			{rows.length > 0 && (
				<div
					className="surface table-panel overflow-x-auto"
					tabIndex={0}
					role="region"
					aria-label={`${title} (desplazable)`}
				>
					<table className="stack w-full border-collapse text-sm lg:min-w-[44rem]">
						<caption className="sr-only">{title}</caption>
						<thead>
							<tr className="border-b border-rule text-left">
								{columns.map((c) => (
									<th key={c.header} scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
										{c.header}
									</th>
								))}
								{canWrite && (
									<th scope="col" className="eyebrow py-2.5 text-right font-semibold">
										Acciones
									</th>
								)}
							</tr>
						</thead>
						<tbody>
							{rows.map((row) => (
								<tr
									key={row.id}
									className={cx(
										"border-b border-rule align-middle",
										!row.active && "text-graphite",
									)}
								>
									{columns.map((c, i) => (
										<td
											key={c.header}
											data-label={c.header}
											className={cx("py-2.5 pr-4", c.className)}
										>
											{c.cell(row)}
											{i === 0 && !row.active && (
												<span className="ml-2 text-xs font-semibold">(archivado)</span>
											)}
										</td>
									))}
									{canWrite && (
										<td className="py-2 text-right">
											<div className="controls flex justify-end gap-1">
												{rowActions?.(row)}
												{row.active && (
													<Button
														variant="quiet"
														icon={<PencilSimpleIcon size={16} />}
														aria-label={`Editar ${rowName(row)}`}
														onClick={() => {
															setNotice(null);
															setEditing(row);
														}}
													>
														Editar
													</Button>
												)}
												<Button
													variant="quiet"
													icon={
														row.active ? (
															<ArchiveIcon size={16} />
														) : (
															<ArrowCounterClockwiseIcon size={16} />
														)
													}
													aria-label={`${row.active ? "Archivar" : "Restaurar"} ${rowName(row)}`}
													disabled={toggle.isPending}
													onClick={() => toggle.mutate(row)}
												>
													{row.active ? "Archivar" : "Restaurar"}
												</Button>
											</div>
										</td>
									)}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{rows.length >= 2000 && (
				<p className="text-xs text-graphite">
					Se muestran los primeros 2.000 registros. Usa los filtros para acotar.
				</p>
			)}
		</section>
	);
}
