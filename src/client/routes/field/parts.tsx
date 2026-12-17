import {
	CameraIcon,
	CloudArrowUpIcon,
	CloudCheckIcon,
	CloudSlashIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { PHOTO_KIND_LABELS, type PhotoKind } from "../../../shared/field/schemas.ts";
import { formatTime } from "../../../shared/format.ts";
import type { OutboxEntry } from "../../offline/db.ts";
import { dismissRejected, enqueue, flushOutbox } from "../../offline/outbox.ts";
import { compressPhoto, sha256Hex } from "../../offline/photos.ts";
import type { OutboxState } from "../../offline/useOutbox.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Message } from "../../ui/Message.tsx";
import type { EquipmentItem, FieldConfig, OrderDetail } from "./api.ts";

/** Estado de sincronización siempre visible en campo (§4.3). */
export function SyncBar({ state }: { state: OutboxState }) {
	const queryClient = useQueryClient();
	const { online, pending, rejected, syncing } = state;
	let Icon = CloudCheckIcon;
	let text = "En línea · todo sincronizado";
	let tone = "text-ok";
	if (!online) {
		Icon = CloudSlashIcon;
		text =
			pending > 0
				? `Sin conexión · ${pending === 1 ? "1 registro guardado" : `${pending} registros guardados`} en el teléfono`
				: "Sin conexión · puede seguir registrando";
		tone = "text-caution";
	} else if (pending > 0) {
		Icon = CloudArrowUpIcon;
		text = syncing
			? `Enviando ${pending === 1 ? "1 registro" : `${pending} registros`}…`
			: `${pending === 1 ? "1 registro" : `${pending} registros`} por enviar`;
		tone = "text-brand";
	}
	return (
		<div className="flex flex-col gap-2">
			<div className="flex min-h-8 items-center justify-between gap-2">
				<p role="status" className={cx("flex items-center gap-1.5 text-xs font-semibold", tone)}>
					<Icon aria-hidden size={18} />
					{text}
				</p>
				{online && pending > 0 && !syncing && (
					<button
						type="button"
						onClick={() => void flushOutbox(queryClient)}
						className="min-h-8 px-2 text-xs font-semibold text-brand underline"
					>
						Enviar ahora
					</button>
				)}
			</div>
			{rejected.map((entry) => (
				<RejectedEntry key={entry.seq} entry={entry} />
			))}
		</div>
	);
}

/** Lo que el servidor no aceptó: gana el servidor y se avisa (§4.3). */
function RejectedEntry({ entry }: { entry: OutboxEntry }) {
	return (
		<Message
			tone="fail"
			title={`${entry.label} · ${entry.orderCode}: ${entry.error?.title ?? "no se aplicó"}`}
			action={
				<Button
					variant="secondary"
					size="field"
					onClick={() => void dismissRejected(entry.seq as number)}
				>
					Entendido
				</Button>
			}
		>
			{entry.error?.detail ?? "El servidor tiene un estado más reciente de esta orden."} Registrado
			a las {formatTime(entry.createdAt)}.
		</Message>
	);
}

/** Opciones excluyentes en botones grandes que bajan de línea (≥ 48 px, §5.7). */
export function ChoiceChips({
	legend,
	options,
	value,
	onChange,
	error,
}: {
	legend: string;
	options: ReadonlyArray<{ value: string; label: string; warn?: boolean }>;
	value: string;
	onChange: (value: string) => void;
	error?: string | undefined;
}) {
	const name = useId();
	return (
		<fieldset className="flex flex-col gap-2" aria-invalid={error ? true : undefined}>
			<legend className="mb-2 text-base font-semibold">{legend}</legend>
			<div className="flex flex-wrap gap-2">
				{options.map((option) => {
					const active = option.value === value;
					return (
						<label
							key={option.value}
							className={cx(
								"flex min-h-12 cursor-pointer items-center gap-2 rounded-sm border px-4 text-base font-semibold",
								"has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
								active
									? "border-ink bg-ink text-paper"
									: error
										? "border-fail bg-paper-raised text-ink"
										: "border-control bg-paper-raised text-ink",
							)}
						>
							<input
								type="radio"
								name={name}
								value={option.value}
								checked={active}
								onChange={() => onChange(option.value)}
								className="sr-only"
							/>
							{option.warn && <WarningIcon aria-hidden size={18} />}
							{option.label}
						</label>
					);
				})}
			</div>
			{error && (
				<p role="alert" className="text-sm font-semibold text-fail">
					{error}
				</p>
			)}
		</fieldset>
	);
}

export interface EquipmentDraft {
	physicalState: string;
	functionalState: string;
	maintenanceReport: string;
	notes: string;
}

export const emptyDraft: EquipmentDraft = {
	physicalState: "",
	functionalState: "",
	maintenanceReport: "",
	notes: "",
};

/** Estado de un equipo: físico, funcional, reporte de mantenimiento y observaciones (ADR 0018). */
export function EquipmentCard({
	item,
	draft,
	config,
	onChange,
	showErrors,
}: {
	item: Pick<EquipmentItem, "id" | "code" | "name"> & { serial?: string | null };
	draft: EquipmentDraft;
	config: Pick<FieldConfig, "physicalStates" | "functionalStates" | "blockingFunctionalStates">;
	onChange: (draft: EquipmentDraft) => void;
	showErrors: boolean;
}) {
	const blocking = new Set(config.blockingFunctionalStates.map((s) => s.toLowerCase()));
	const isBlocking = blocking.has(draft.functionalState.toLowerCase());
	return (
		<section
			className="flex flex-col gap-4 border-t border-ink pt-4"
			aria-label={`Equipo ${item.code}`}
		>
			<div>
				<h3 className="text-lg leading-6 font-semibold">{item.name}</h3>
				<p className="font-mono text-sm text-graphite">
					{item.code}
					{item.serial ? ` · Serie ${item.serial}` : ""}
				</p>
			</div>
			<ChoiceChips
				legend="Estado físico"
				options={config.physicalStates.map((s) => ({ value: s, label: s }))}
				value={draft.physicalState}
				onChange={(physicalState) => onChange({ ...draft, physicalState })}
				error={showErrors && !draft.physicalState ? "Elija el estado físico." : undefined}
			/>
			<ChoiceChips
				legend="Estado funcional"
				options={config.functionalStates.map((s) => ({
					value: s,
					label: s,
					warn: blocking.has(s.toLowerCase()),
				}))}
				value={draft.functionalState}
				onChange={(functionalState) => onChange({ ...draft, functionalState })}
				error={showErrors && !draft.functionalState ? "Elija el estado funcional." : undefined}
			/>
			{isBlocking && (
				<Message tone="caution" title="El equipo quedará fuera de servicio">
					La orden no pasará a entrega hasta que usted reverifique este equipo.
				</Message>
			)}
			<TextInput
				label="N.º de reporte de mantenimiento"
				hint="Opcional"
				value={draft.maintenanceReport}
				onChange={(maintenanceReport) => onChange({ ...draft, maintenanceReport })}
				maxLength={40}
			/>
			<TextInput
				label="Observaciones del equipo"
				hint="Opcional"
				value={draft.notes}
				onChange={(notes) => onChange({ ...draft, notes })}
				maxLength={500}
				multiline
			/>
		</section>
	);
}

export function TextInput({
	label,
	hint,
	value,
	onChange,
	maxLength,
	multiline,
	rows = 3,
	error,
	type = "text",
	min,
}: {
	label: string;
	hint?: string;
	value: string;
	onChange: (value: string) => void;
	maxLength?: number;
	multiline?: boolean;
	/** Alto del área de texto en líneas. */
	rows?: number;
	error?: string | undefined;
	type?: "text" | "date";
	min?: string;
}) {
	const id = useId();
	const className = cx(
		"w-full rounded-sm border bg-paper-raised px-3 text-lg text-ink",
		"focus:outline-none focus-visible:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)]",
		error ? "border-2 border-fail" : "border-control",
	);
	return (
		<div className="flex flex-col gap-1.5">
			<label
				htmlFor={id}
				className="flex items-baseline justify-between gap-2 text-base font-semibold"
			>
				{label}
				{hint && <span className="text-sm font-normal text-graphite">{hint}</span>}
			</label>
			{multiline ? (
				<textarea
					id={id}
					value={value}
					maxLength={maxLength}
					rows={rows}
					onChange={(e) => onChange(e.target.value)}
					className={cx(className, "min-h-24 py-3")}
					aria-invalid={error ? true : undefined}
				/>
			) : (
				<input
					id={id}
					type={type}
					value={value}
					maxLength={maxLength}
					min={min}
					onChange={(e) => onChange(e.target.value)}
					className={cx(className, "min-h-14")}
					aria-invalid={error ? true : undefined}
				/>
			)}
			{error && (
				<p role="alert" className="text-sm font-semibold text-fail">
					{error}
				</p>
			)}
		</div>
	);
}

/** Miniatura de una foto: la del servidor o la que espera en la cola. */
function Thumb({ src, label }: { src: string; label: string }) {
	return (
		<figure className="flex w-24 flex-col gap-1">
			<img
				src={src}
				alt={label}
				className="aspect-square w-24 rounded-sm border border-rule bg-paper-sunk object-cover"
			/>
			<figcaption className="text-xs text-graphite">{label}</figcaption>
		</figure>
	);
}

function useObjectUrl(blob: Blob | undefined) {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		if (!blob) return;
		const next = URL.createObjectURL(blob);
		setUrl(next);
		return () => URL.revokeObjectURL(next);
	}, [blob]);
	return url;
}

function QueuedThumb({ entry }: { entry: OutboxEntry }) {
	const url = useObjectUrl(entry.blob);
	const kind = (entry.headers?.["x-photo-kind"] ?? "before") as PhotoKind;
	return url ? <Thumb src={url} label={`${PHOTO_KIND_LABELS[kind]} · por enviar`} /> : null;
}

/** Fotos opcionales del antes y el después (ADR 0022), comprimidas en el teléfono. */
export function PhotoSection({ detail, queued }: { detail: OrderDetail; queued: OutboxEntry[] }) {
	const queryClient = useQueryClient();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const photos = queued.filter((e) => e.action.kind === "photo");
	const used = detail.photos.length + photos.length;
	const left = Math.max(0, detail.settings.photosMaxPerOrder - used);

	async function add(kind: PhotoKind, file: File | undefined) {
		if (!file) return;
		setBusy(true);
		setError(null);
		try {
			const blob = await compressPhoto(file);
			const hash = await sha256Hex(blob);
			await enqueue(
				{
					orderId: detail.order.id,
					orderCode: detail.order.code,
					action: { kind: "photo" },
					label: `Foto del ${kind === "before" ? "antes" : "después"}`,
					path: `/field/orders/${detail.order.id}/photos?kind=${kind}`,
					blob,
					headers: {
						"content-type": blob.type || "image/jpeg",
						"x-content-sha256": hash,
						"x-captured-at": new Date().toISOString(),
						"x-photo-kind": kind,
					},
				},
				queryClient,
			);
		} catch (e) {
			setError(e instanceof Error ? e.message : "No se pudo procesar la foto.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className="flex flex-col gap-3" aria-labelledby="fotos-titulo">
			<div className="flex items-baseline justify-between gap-2">
				<h2 id="fotos-titulo" className="eyebrow">
					Fotos del antes y el después
				</h2>
				<span className="text-sm text-graphite">
					{detail.settings.photosRequired ? "Obligatorias" : "Opcionales"}
				</span>
			</div>
			{used > 0 && (
				<div className="flex flex-wrap gap-3">
					{detail.photos.map((p) => (
						<Thumb
							key={p.id}
							src={`/api/v1/field/orders/${detail.order.id}/photos/${p.id}`}
							label={PHOTO_KIND_LABELS[p.kind]}
						/>
					))}
					{photos.map((e) => (
						<QueuedThumb key={e.seq} entry={e} />
					))}
				</div>
			)}
			{left > 0 ? (
				<div className="grid grid-cols-2 gap-2">
					{(["before", "after"] as const).map((kind) => (
						<label
							key={kind}
							className={cx(
								"flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-sm border border-control bg-paper-raised px-3 text-base font-semibold text-ink",
								"has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
								busy && "pointer-events-none opacity-45",
							)}
						>
							<CameraIcon aria-hidden size={22} />
							{kind === "before" ? "Foto del antes" : "Foto del después"}
							<input
								type="file"
								accept="image/*"
								capture="environment"
								className="sr-only"
								disabled={busy}
								onChange={(e) => {
									void add(kind, e.target.files?.[0]);
									e.target.value = "";
								}}
							/>
						</label>
					))}
				</div>
			) : (
				<p className="text-sm text-graphite">
					Ya tiene las {detail.settings.photosMaxPerOrder} fotos que admite esta orden.
				</p>
			)}
			{busy && <p className="text-sm text-graphite">Reduciendo la foto…</p>}
			{error && (
				<p role="alert" className="text-sm font-semibold text-fail">
					{error}
				</p>
			)}
		</section>
	);
}
