import {
	ArchiveIcon,
	ArrowCounterClockwiseIcon,
	ArrowDownIcon,
	ArrowUpIcon,
	CameraIcon,
	PlusIcon,
	TrashIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import type { Role } from "../../../shared/auth/roles.ts";
import { formatDate } from "../../../shared/format.ts";
import type { ProtocolStep } from "../../../shared/schemas/catalog.ts";
import {
	SURFACE_CATEGORIES,
	SURFACE_CATEGORY_LABELS,
} from "../../../shared/schemas/catalog-input.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem, type ProblemBody } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { Checkbox, Select } from "../../ui/Select.tsx";
import type { Protocol, Template, TemplateCheckpoint } from "./api.ts";
import { compressPhoto } from "./photo.ts";

const EXAMPLE_NOTE = "EJEMPLO — validar con el Comité de Infecciones";
const isExampleName = (name: string) => /EJEMPLO/i.test(name);

function useArchive(path: string) {
	return useMutation({
		mutationFn: ({ id, active }: { id: string; active: boolean }) =>
			api(`${path}/${id}/${active ? "archive" : "restore"}`, { method: "POST" }),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ["catalog"] }),
	});
}

function ErrorMessage({ error }: { error: unknown }) {
	if (!(error instanceof ApiProblem)) return null;
	const details = Object.values(error.problem.errors ?? {}).flat();
	return (
		<Message tone="fail" title={error.problem.title}>
			{details.length > 0 ? details.join(" ") : error.problem.detail}
		</Message>
	);
}

/** Mover un elemento de una lista hacia arriba o abajo. */
function move<T>(list: T[], index: number, delta: -1 | 1): T[] {
	const target = index + delta;
	if (target < 0 || target >= list.length) return list;
	const next = [...list];
	[next[index], next[target]] = [next[target] as T, next[index] as T];
	return next;
}

function RowControls({
	index,
	count,
	label,
	onMove,
	onRemove,
}: {
	index: number;
	count: number;
	label: string;
	onMove: (delta: -1 | 1) => void;
	onRemove: () => void;
}) {
	return (
		<div className="flex shrink-0 gap-1 self-end">
			<Button
				variant="quiet"
				aria-label={`Subir ${label}`}
				disabled={index === 0}
				onClick={() => onMove(-1)}
				icon={<ArrowUpIcon size={16} />}
			/>
			<Button
				variant="quiet"
				aria-label={`Bajar ${label}`}
				disabled={index === count - 1}
				onClick={() => onMove(1)}
				icon={<ArrowDownIcon size={16} />}
			/>
			<Button
				variant="quiet"
				aria-label={`Quitar ${label}`}
				onClick={onRemove}
				icon={<TrashIcon size={16} />}
			/>
		</div>
	);
}

function VersionCard({
	title,
	meta,
	actions,
	children,
}: {
	title: ReactNode;
	meta: ReactNode;
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<article className="surface flex flex-col gap-3 p-5">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0">
					<h3 className="text-base font-semibold">{title}</h3>
					<p className="text-xs text-graphite">{meta}</p>
				</div>
				{actions && <div className="controls flex flex-wrap gap-1">{actions}</div>}
			</header>
			{children}
		</article>
	);
}

// ---------- Plantillas de puntos de control ----------

interface DraftPoint {
	key: string;
	name: string;
	surfaceCategory: TemplateCheckpoint["surfaceCategory"];
	copyPhotoFrom: string | null;
}

const newKey = () => crypto.randomUUID();

async function uploadPhoto(checkpointId: string, file: File) {
	const blob = await compressPhoto(file);
	const response = await fetch(`/api/v1/catalog/checkpoints/${checkpointId}/reference-photo`, {
		method: "PUT",
		credentials: "same-origin",
		headers: { "content-type": blob.type },
		body: blob,
	}).catch(() => null);
	if (!response) {
		throw new ApiProblem({
			title: "Sin conexión con el servidor",
			status: 0,
			code: "network_error",
		});
	}
	if (!response.ok) throw new ApiProblem((await response.json()) as ProblemBody);
}

function PhotoCell({ point, canWrite }: { point: TemplateCheckpoint; canWrite: boolean }) {
	const input = useRef<HTMLInputElement>(null);
	const [version, setVersion] = useState(0);
	const upload = useMutation({
		mutationFn: (file: File) => uploadPhoto(point.id, file),
		onSuccess: async () => {
			setVersion((v) => v + 1);
			await queryClient.invalidateQueries({ queryKey: ["catalog", "checkpoint-templates"] });
		},
	});
	const hasPhoto = point.hasPhoto || version > 0;
	return (
		<div className="flex items-center gap-3">
			{hasPhoto ? (
				<img
					src={`/api/v1/catalog/checkpoints/${point.id}/reference-photo?v=${version}`}
					alt={`Dónde se pasa el hisopo: ${point.name}`}
					className="size-14 rounded-sm border border-rule object-cover"
					loading="lazy"
				/>
			) : (
				<span className="text-xs text-graphite">Sin foto</span>
			)}
			{canWrite && (
				<>
					<input
						ref={input}
						type="file"
						accept="image/*"
						capture="environment"
						className="sr-only"
						tabIndex={-1}
						aria-hidden
						onChange={(e) => {
							const file = e.target.files?.[0];
							if (file) upload.mutate(file);
							e.target.value = "";
						}}
					/>
					<Button
						variant="quiet"
						icon={<CameraIcon size={16} />}
						aria-label={`${hasPhoto ? "Cambiar" : "Subir"} foto de referencia de ${point.name}`}
						disabled={upload.isPending}
						onClick={() => input.current?.click()}
					>
						{upload.isPending ? "Subiendo…" : hasPhoto ? "Cambiar" : "Subir foto"}
					</Button>
				</>
			)}
			{upload.error && (
				<span role="alert" className="text-xs font-semibold text-fail">
					{upload.error instanceof ApiProblem
						? (upload.error.problem.detail ?? upload.error.problem.title)
						: "No se pudo subir la foto."}
				</span>
			)}
		</div>
	);
}

function TemplateEditor({ template, onDone }: { template: Template | null; onDone: () => void }) {
	const headingId = useId();
	const [name, setName] = useState(template?.name ?? "");
	const [points, setPoints] = useState<DraftPoint[]>(() =>
		template
			? template.checkpoints.map((p) => ({
					key: p.id,
					name: p.name,
					surfaceCategory: p.surfaceCategory,
					copyPhotoFrom: p.hasPhoto ? p.id : null,
				}))
			: [{ key: newKey(), name: "", surfaceCategory: "high_touch", copyPhotoFrom: null }],
	);
	const save = useMutation({
		mutationFn: () => {
			const checkpoints = points.map(({ name: n, surfaceCategory, copyPhotoFrom }) => ({
				name: n,
				surfaceCategory,
				copyPhotoFrom,
			}));
			return template
				? api(`/catalog/checkpoint-templates/${template.id}/versions`, {
						method: "POST",
						body: { checkpoints },
					})
				: api("/catalog/checkpoint-templates", { method: "POST", body: { name, checkpoints } });
		},
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["catalog"] });
			onDone();
		},
	});
	const update = (i: number, patch: Partial<DraftPoint>) =>
		setPoints((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));

	return (
		<form
			className="surface flex flex-col gap-4 p-5"
			aria-labelledby={headingId}
			noValidate
			onSubmit={(e: FormEvent) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<div>
				<h3 id={headingId} className="text-lg font-semibold">
					{template ? `Nueva versión de ${template.name}` : "Nueva plantilla de puntos"}
				</h3>
				<p className="text-sm text-graphite">
					{template
						? `Al guardar se publica la versión ${(template.version ?? 0) + 1}. Las órdenes ya creadas conservan la versión con la que nacieron.`
						: "Al guardar se publica la versión 1."}
				</p>
			</div>
			{!template && (
				<Field
					label="Nombre de la plantilla"
					value={name}
					onChange={(e) => setName(e.target.value)}
				/>
			)}
			<ol className="flex flex-col gap-3">
				{points.map((p, i) => (
					<li key={p.key} className="flex flex-wrap items-end gap-3 border-b border-rule pb-3">
						<span className="w-6 self-center font-mono text-sm text-graphite tabular-nums">
							{i + 1}
						</span>
						<Field
							className="min-w-48 flex-1"
							label="Punto de control"
							value={p.name}
							onChange={(e) => update(i, { name: e.target.value })}
							hint={p.copyPhotoFrom ? "Conserva su foto de referencia." : undefined}
						/>
						<Select
							className="min-w-44"
							label="Superficie"
							value={p.surfaceCategory}
							onChange={(e) =>
								update(i, { surfaceCategory: e.target.value as DraftPoint["surfaceCategory"] })
							}
							options={SURFACE_CATEGORIES.map((v) => ({
								value: v,
								label: SURFACE_CATEGORY_LABELS[v],
							}))}
						/>
						<RowControls
							index={i}
							count={points.length}
							label={p.name || `punto ${i + 1}`}
							onMove={(d) => setPoints((list) => move(list, i, d))}
							onRemove={() => setPoints((list) => list.filter((_, j) => j !== i))}
						/>
					</li>
				))}
			</ol>
			<div>
				<Button
					variant="secondary"
					icon={<PlusIcon size={16} />}
					onClick={() =>
						setPoints((list) => [
							...list,
							{ key: newKey(), name: "", surfaceCategory: "high_touch", copyPhotoFrom: null },
						])
					}
				>
					Agregar punto
				</Button>
			</div>
			<ErrorMessage error={save.error} />
			<div className="controls flex flex-wrap gap-2">
				<Button type="submit" disabled={save.isPending}>
					{save.isPending ? "Publicando…" : "Publicar versión"}
				</Button>
				<Button variant="quiet" onClick={onDone}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}

export function TemplatesSection({ roles }: { roles: Role[] }) {
	const canWrite = roles.some((r) => r === "admin" || r === "quality");
	const [editing, setEditing] = useState<Template | "new" | null>(null);
	const [showArchived, setShowArchived] = useState(false);
	const list = useQuery({
		queryKey: ["catalog", "checkpoint-templates", ""],
		queryFn: () => api<Template[]>("/catalog/checkpoint-templates"),
	});
	const archive = useArchive("/catalog/checkpoint-templates");
	const templates = (list.data ?? []).filter((t) => showArchived || t.active);

	return (
		<section aria-labelledby="plantillas" className="flex flex-col gap-4">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h2 id="plantillas" className="text-lg font-semibold">
						Plantillas de puntos de control
					</h2>
					<p className="max-w-prose text-sm text-graphite">
						Los puntos donde se mide con el luminómetro. La foto de referencia muestra dónde pasar
						el hisopo.
					</p>
				</div>
				<div className="controls flex flex-wrap items-center gap-3">
					<Checkbox label="Mostrar archivadas" checked={showArchived} onChange={setShowArchived} />
					{canWrite && (
						<Button
							variant="secondary"
							icon={<PlusIcon size={16} />}
							onClick={() => setEditing("new")}
						>
							Agregar plantilla
						</Button>
					)}
				</div>
			</div>
			{editing && (
				<TemplateEditor
					key={editing === "new" ? "new" : editing.id}
					template={editing === "new" ? null : editing}
					onDone={() => setEditing(null)}
				/>
			)}
			<ErrorMessage error={archive.error} />
			{list.isPending && <p className="text-sm text-graphite">Cargando…</p>}
			<ErrorMessage error={list.error} />
			{list.data && templates.length === 0 && (
				<EmptyState title="Aún no hay plantillas">
					Crea la primera con «Agregar plantilla».
				</EmptyState>
			)}
			<div className="grid gap-4 xl:grid-cols-2">
				{templates.map((t) => (
					<VersionCard
						key={t.id}
						title={
							<>
								{t.name}
								{!t.active && <span className="ml-2 text-xs text-graphite">(archivada)</span>}
							</>
						}
						meta={`Versión ${t.version ?? "—"}${t.publishedAt ? ` · publicada el ${formatDate(t.publishedAt)}` : ""} · ${t.typeCount} ${t.typeCount === 1 ? "tipo la usa" : "tipos la usan"}${isExampleName(t.name) ? ` · ${EXAMPLE_NOTE}` : ""}`}
						actions={
							canWrite && (
								<>
									{t.active && (
										<Button
											variant="secondary"
											onClick={() => setEditing(t)}
											aria-label={`Nueva versión de ${t.name}`}
										>
											Nueva versión
										</Button>
									)}
									<Button
										variant="quiet"
										icon={
											t.active ? <ArchiveIcon size={16} /> : <ArrowCounterClockwiseIcon size={16} />
										}
										aria-label={`${t.active ? "Archivar" : "Restaurar"} ${t.name}`}
										onClick={() => archive.mutate({ id: t.id, active: t.active })}
									>
										{t.active ? "Archivar" : "Restaurar"}
									</Button>
								</>
							)
						}
					>
						<table className="w-full border-collapse text-sm">
							<caption className="sr-only">Puntos de {t.name}</caption>
							<thead>
								<tr className="border-b border-rule text-left">
									<th scope="col" className="eyebrow py-2 pr-3 font-semibold">
										N.º
									</th>
									<th scope="col" className="eyebrow py-2 pr-3 font-semibold">
										Punto
									</th>
									<th scope="col" className="eyebrow py-2 font-semibold">
										Foto de referencia
									</th>
								</tr>
							</thead>
							<tbody>
								{t.checkpoints.map((p) => (
									<tr key={p.id} className="border-b border-rule align-middle">
										<td className="py-2 pr-3 font-mono text-graphite tabular-nums">
											{p.sortOrder}
										</td>
										<td className="py-2 pr-3">
											<p className="font-semibold">{p.name}</p>
											<p className="text-xs text-graphite">
												{SURFACE_CATEGORY_LABELS[p.surfaceCategory]}
											</p>
										</td>
										<td className="py-2">
											<PhotoCell point={p} canWrite={canWrite && t.active} />
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</VersionCard>
				))}
			</div>
		</section>
	);
}

// ---------- Protocolos ----------

type DraftStep = ProtocolStep & { key: string };

function ProtocolEditor({ protocol, onDone }: { protocol: Protocol | null; onDone: () => void }) {
	const headingId = useId();
	const [name, setName] = useState(protocol?.name ?? "");
	const [steps, setSteps] = useState<DraftStep[]>(() =>
		protocol
			? protocol.steps.map((s) => ({ ...s, key: s.id }))
			: [
					{
						key: newKey(),
						id: newKey(),
						text: "",
						kind: "check",
						required: true,
						reasonWhenNo: false,
					},
				],
	);
	const save = useMutation({
		mutationFn: () => {
			const body = steps.map(({ key: _k, ...s }) => s);
			return protocol
				? api(`/catalog/protocols/${protocol.id}/versions`, {
						method: "POST",
						body: { steps: body },
					})
				: api("/catalog/protocols", { method: "POST", body: { name, steps: body } });
		},
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["catalog"] });
			onDone();
		},
	});
	const update = (i: number, patch: Partial<DraftStep>) =>
		setSteps((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));

	return (
		<form
			className="surface flex flex-col gap-4 p-5"
			aria-labelledby={headingId}
			noValidate
			onSubmit={(e: FormEvent) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<div>
				<h3 id={headingId} className="text-lg font-semibold">
					{protocol ? `Nueva versión de ${protocol.name}` : "Nuevo protocolo"}
				</h3>
				<p className="text-sm text-graphite">
					Una pregunta de sí o no puede exigir el motivo cuando la respuesta es no, como «¿Los
					equipos con batería quedan conectados?».
				</p>
			</div>
			{!protocol && (
				<Field
					label="Nombre del protocolo"
					value={name}
					onChange={(e) => setName(e.target.value)}
				/>
			)}
			<ol className="flex flex-col gap-3">
				{steps.map((s, i) => (
					<li key={s.key} className="flex flex-col gap-2 border-b border-rule pb-3">
						<div className="flex flex-wrap items-end gap-3">
							<span className="w-6 self-center font-mono text-sm text-graphite tabular-nums">
								{i + 1}
							</span>
							<Field
								className="min-w-56 flex-1"
								label="Paso"
								value={s.text}
								onChange={(e) => update(i, { text: e.target.value })}
							/>
							<Select
								className="min-w-40"
								label="Tipo"
								value={s.kind}
								onChange={(e) => {
									const kind = e.target.value as DraftStep["kind"];
									update(i, { kind, reasonWhenNo: kind === "yes_no" ? s.reasonWhenNo : false });
								}}
								options={[
									{ value: "check", label: "Marcar como hecho" },
									{ value: "yes_no", label: "Pregunta de sí o no" },
								]}
							/>
							<RowControls
								index={i}
								count={steps.length}
								label={s.text || `paso ${i + 1}`}
								onMove={(d) => setSteps((list) => move(list, i, d))}
								onRemove={() => setSteps((list) => list.filter((_, j) => j !== i))}
							/>
						</div>
						<div className="flex flex-wrap gap-x-6 pl-9">
							<Checkbox
								label="Obligatorio"
								checked={s.required}
								onChange={(v) => update(i, { required: v })}
							/>
							{s.kind === "yes_no" && (
								<Checkbox
									label="Pedir el motivo si la respuesta es no"
									checked={s.reasonWhenNo}
									onChange={(v) => update(i, { reasonWhenNo: v })}
								/>
							)}
						</div>
					</li>
				))}
			</ol>
			<div>
				<Button
					variant="secondary"
					icon={<PlusIcon size={16} />}
					onClick={() =>
						setSteps((list) => [
							...list,
							{
								key: newKey(),
								id: newKey(),
								text: "",
								kind: "check",
								required: true,
								reasonWhenNo: false,
							},
						])
					}
				>
					Agregar paso
				</Button>
			</div>
			<ErrorMessage error={save.error} />
			<div className="controls flex flex-wrap gap-2">
				<Button type="submit" disabled={save.isPending}>
					{save.isPending ? "Publicando…" : "Publicar versión"}
				</Button>
				<Button variant="quiet" onClick={onDone}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}

export function ProtocolsSection({ roles }: { roles: Role[] }) {
	const canWrite = roles.some((r) => r === "admin" || r === "quality");
	const [editing, setEditing] = useState<Protocol | "new" | null>(null);
	const [showArchived, setShowArchived] = useState(false);
	const list = useQuery({
		queryKey: ["catalog", "protocols", ""],
		queryFn: () => api<Protocol[]>("/catalog/protocols"),
	});
	const archive = useArchive("/catalog/protocols");
	const protocols = (list.data ?? []).filter((p) => showArchived || p.active);

	return (
		<section aria-labelledby="protocolos" className="flex flex-col gap-4">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h2 id="protocolos" className="text-lg font-semibold">
						Protocolos
					</h2>
					<p className="max-w-prose text-sm text-graphite">
						Los pasos del checklist que el operario completa en campo. Los define Calidad.
					</p>
				</div>
				<div className="controls flex flex-wrap items-center gap-3">
					<Checkbox label="Mostrar archivados" checked={showArchived} onChange={setShowArchived} />
					{canWrite && (
						<Button
							variant="secondary"
							icon={<PlusIcon size={16} />}
							onClick={() => setEditing("new")}
						>
							Agregar protocolo
						</Button>
					)}
				</div>
			</div>
			{editing && (
				<ProtocolEditor
					key={editing === "new" ? "new" : editing.id}
					protocol={editing === "new" ? null : editing}
					onDone={() => setEditing(null)}
				/>
			)}
			<ErrorMessage error={archive.error} />
			{list.isPending && <p className="text-sm text-graphite">Cargando…</p>}
			<ErrorMessage error={list.error} />
			{list.data && protocols.length === 0 && (
				<EmptyState title="Aún no hay protocolos">
					Crea el primero con «Agregar protocolo».
				</EmptyState>
			)}
			<div className="grid gap-4 xl:grid-cols-2">
				{protocols.map((p) => (
					<VersionCard
						key={p.id}
						title={
							<>
								{p.name}
								{!p.active && <span className="ml-2 text-xs text-graphite">(archivado)</span>}
							</>
						}
						meta={`Versión ${p.version ?? "—"}${p.publishedAt ? ` · publicada el ${formatDate(p.publishedAt)}` : ""} · ${p.typeCount} ${p.typeCount === 1 ? "tipo lo usa" : "tipos lo usan"}${p.isExample || isExampleName(p.name) ? ` · ${EXAMPLE_NOTE}` : ""}`}
						actions={
							canWrite && (
								<>
									{p.active && (
										<Button
											variant="secondary"
											onClick={() => setEditing(p)}
											aria-label={`Nueva versión de ${p.name}`}
										>
											Nueva versión
										</Button>
									)}
									<Button
										variant="quiet"
										icon={
											p.active ? <ArchiveIcon size={16} /> : <ArrowCounterClockwiseIcon size={16} />
										}
										aria-label={`${p.active ? "Archivar" : "Restaurar"} ${p.name}`}
										onClick={() => archive.mutate({ id: p.id, active: p.active })}
									>
										{p.active ? "Archivar" : "Restaurar"}
									</Button>
								</>
							)
						}
					>
						<ol className="flex flex-col gap-2 text-sm">
							{p.steps.map((s, i) => (
								<li key={s.id} className="flex gap-3 border-b border-rule pb-2">
									<span className="w-5 shrink-0 font-mono text-graphite tabular-nums">{i + 1}</span>
									<div>
										<p>{s.text}</p>
										<p className="text-xs text-graphite">
											{[
												s.kind === "yes_no" ? "Sí o no" : "Marcar como hecho",
												s.required ? "obligatorio" : "opcional",
												s.reasonWhenNo && "pide motivo si es no",
											]
												.filter(Boolean)
												.join(" · ")}
										</p>
									</div>
								</li>
							))}
						</ol>
					</VersionCard>
				))}
			</div>
		</section>
	);
}
