import { ArrowCounterClockwiseIcon, ArrowLeftIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Role } from "../../../../shared/auth/roles.ts";
import { formatDateTime, formatInteger, formatMonth } from "../../../../shared/format.ts";
import { canCancelCycle } from "../../../../shared/scheduling/cycle.ts";
import { BATCH_SOURCE_LABELS } from "../../../../shared/schemas/scheduling.ts";
import {
	WORK_ORDER_STATUS_LABELS,
	type WorkOrderStatus,
} from "../../../../shared/work-order/states.ts";
import { queryClient } from "../../../auth/session.ts";
import { api, ApiProblem } from "../../../lib/api.ts";
import { Button, buttonClasses } from "../../../ui/Button.tsx";
import { Dialog } from "../../../ui/Dialog.tsx";
import { Field } from "../../../ui/Field.tsx";
import { EmptyState, Message } from "../../../ui/Message.tsx";
import { PageHeader } from "../../common/PageHeader.tsx";
import { ORDERS_KEY } from "../api.ts";
import { cycleRange } from "../cycle-text.ts";
import { SiteSelect } from "../filters.tsx";
import {
	type Batch,
	BATCHES_KEY,
	type BatchStatus,
	cancelCycle,
	type UndoResult,
	useBatches,
} from "./api.ts";

const STATUS_LABELS: Record<BatchStatus, string> = {
	staging: "En preparación",
	active: "Activo",
	undone: "Deshecho",
	discarded: "Descartado",
};
const ACTION_LABELS: Record<string, string> = {
	reassign: "Reasignar",
	move: "Mover",
	window: "Cambiar ventana",
	cancel: "Cancelar",
};

function describe(b: Batch): string {
	if (b.source === "cycle")
		return b.summary.cycle ? `Ciclo del ${cycleRange(b.summary.cycle)}` : "Ciclo";
	if (b.source === "monthly")
		return b.summary.month
			? `Programación de ${formatMonth(b.summary.month)}`
			: "Programación mensual";
	if (b.source === "plan") return b.planName ?? "Plan masivo";
	if (b.source === "bulk_edit") {
		const a = b.summary.action;
		if (!a) return "Acción masiva";
		return a.action === "move" && a.days
			? `Mover ${a.days > 0 ? "+" : ""}${a.days} días`
			: (ACTION_LABELS[a.action] ?? a.action);
	}
	return b.summary.fileName || "Importación";
}

function statusText(b: Batch): string {
	if (b.status === "staging")
		return `En preparación · ${b.receivedChunks} de ${b.expectedChunks} tramos`;
	if (b.source === "cycle" && b.status === "undone") return "Anulado";
	return STATUS_LABELS[b.status];
}

/** Historial de lotes con su origen, resumen y el botón Deshacer lote (ADR 0020). */
export function BatchesPage({ roles }: { roles: Role[] }) {
	const canWrite = roles.some((r) => r === "coordinator" || r === "biomedical" || r === "admin");
	const [siteId, setSiteId] = useState<string>();
	const batches = useBatches(siteId);
	const [target, setTarget] = useState<{ batch: Batch; action: "undo" | "discard" } | null>(null);
	const [result, setResult] = useState<{ batch: Batch; undo: UndoResult | null } | null>(null);
	const items = batches.data?.items ?? [];

	return (
		<>
			<PageHeader
				title="Historial de programaciones"
				eyebrow="Programación"
				actions={
					<Link to="/programacion" className={buttonClasses("quiet")}>
						<ArrowLeftIcon aria-hidden="true" size={18} />
						Volver a Programación
					</Link>
				}
			>
				Cada ciclo y cada acción sobre varias órdenes queda aquí. Deshacerlo cancela lo que sigue
				pendiente; nada se borra.
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-6 md:px-8">
				{result && <ResultMessage batch={result.batch} undo={result.undo} />}
				<div className="lg:self-start">
					<SiteSelect value={siteId} onChange={setSiteId} />
				</div>
				{batches.isPending && <p className="text-sm text-graphite">Cargando lotes…</p>}
				{batches.isError && (
					<Message tone="fail" title="No se pudieron cargar los lotes">
						Recarga la página para intentar de nuevo.
					</Message>
				)}
				{batches.isSuccess && items.length === 0 && (
					<EmptyState title="Aún no hay lotes">
						Aparecen aquí cuando abres un ciclo o cambias varias órdenes a la vez.
					</EmptyState>
				)}
				{items.length > 0 && (
					<div className="surface table-panel">
						<table className="hidden w-full text-sm md:table">
							<thead>
								<tr className="border-b border-rule text-left text-xs text-graphite">
									<th scope="col" className="py-2 font-semibold">
										Creado
									</th>
									<th scope="col" className="py-2 font-semibold">
										Origen
									</th>
									<th scope="col" className="py-2 font-semibold">
										Sede
									</th>
									<th scope="col" className="py-2 text-right font-semibold">
										Órdenes
									</th>
									<th scope="col" className="py-2 pl-6 font-semibold">
										Estado
									</th>
									<th scope="col" className="py-2">
										<span className="sr-only">Acciones</span>
									</th>
								</tr>
							</thead>
							<tbody>
								{items.map((b) => (
									<tr key={b.id} className="border-b border-rule align-top">
										<td className="py-3 tabular-nums">
											{formatDateTime(b.createdAt)}
											<span className="block text-xs text-graphite">{b.createdByName ?? "—"}</span>
										</td>
										<td className="py-3">
											<span className="font-semibold">{describe(b)}</span>
											<span className="block text-xs text-graphite">
												{BATCH_SOURCE_LABELS[b.source]}
											</span>
										</td>
										<td className="py-3">{b.siteName}</td>
										<td className="py-3 text-right tabular-nums">
											{formatInteger(b.workOrderCount)}
										</td>
										<td className="py-3 pl-6">
											{statusText(b)}
											{b.undoneAt && (
												<span className="block text-xs text-graphite">
													{formatDateTime(b.undoneAt)} · {b.undoneByName ?? "—"}
													{b.summary.undo?.reason && ` · ${b.summary.undo.reason}`}
												</span>
											)}
										</td>
										<td className="py-2 text-right">
											<BatchAction
												b={b}
												canWrite={canWrite}
												mayCancelCycle={canCancelCycle(roles)}
												onPick={setTarget}
											/>
										</td>
									</tr>
								))}
							</tbody>
						</table>
						<ul className="flex flex-col divide-y divide-rule md:hidden">
							{items.map((b) => (
								<li key={b.id} className="flex flex-col gap-1.5 py-3">
									<div className="flex items-start justify-between gap-3">
										<span className="font-semibold">{describe(b)}</span>
										<span className="text-sm whitespace-nowrap tabular-nums">
											{formatInteger(b.workOrderCount)} OD
										</span>
									</div>
									<span className="text-sm text-graphite">
										{BATCH_SOURCE_LABELS[b.source]} · {b.siteName} · {formatDateTime(b.createdAt)}
									</span>
									<span className="text-sm">
										{statusText(b)}
										{b.summary.undo?.reason && ` · ${b.summary.undo.reason}`}
									</span>
									<BatchAction
										b={b}
										canWrite={canWrite}
										mayCancelCycle={canCancelCycle(roles)}
										onPick={setTarget}
										block
									/>
								</li>
							))}
						</ul>
					</div>
				)}
			</div>
			<ConfirmDialog
				key={target?.batch.id ?? ""}
				target={target}
				onClose={() => setTarget(null)}
				onDone={(batch, undo) => {
					setTarget(null);
					setResult({ batch, undo });
				}}
			/>
		</>
	);
}

function BatchAction({
	b,
	canWrite,
	onPick,
	block,
	mayCancelCycle,
}: {
	b: Batch;
	canWrite: boolean;
	mayCancelCycle: boolean;
	onPick: (t: { batch: Batch; action: "undo" | "discard" }) => void;
	block?: boolean;
}) {
	if (!canWrite) return null;
	if (b.status === "staging")
		return (
			<Button
				variant="secondary"
				block={block ?? false}
				onClick={() => onPick({ batch: b, action: "discard" })}
			>
				Descartar lote
			</Button>
		);
	if (!b.undoable || (b.source === "cycle" && !mayCancelCycle)) return null;
	return (
		<Button
			variant="secondary"
			block={block ?? false}
			onClick={() => onPick({ batch: b, action: "undo" })}
		>
			<ArrowCounterClockwiseIcon aria-hidden="true" size={16} />
			{b.source === "cycle" ? "Anular ciclo" : "Deshacer lote"}
		</Button>
	);
}

function ConfirmDialog({
	target,
	onClose,
	onDone,
}: {
	target: { batch: Batch; action: "undo" | "discard" } | null;
	onClose: () => void;
	onDone: (batch: Batch, undo: UndoResult | null) => void;
}) {
	const [reason, setReason] = useState("");
	const mutation = useMutation({
		mutationFn: async (t: { batch: Batch; action: "undo" | "discard" }) => {
			if (t.action === "discard") {
				const batch = await api<Batch>(`/schedule-batches/${t.batch.id}/discard`, {
					method: "POST",
				});
				return { batch, undo: null };
			}
			if (t.batch.source === "cycle") {
				const r = await cancelCycle(t.batch.id, reason);
				return { batch: r.batch, undo: r };
			}
			const r = await api<UndoResult & { batch: Batch }>(`/schedule-batches/${t.batch.id}/undo`, {
				method: "POST",
			});
			return { batch: r.batch, undo: r };
		},
		onSuccess: (r) => {
			void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
			void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
			mutation.reset();
			onDone(r.batch, r.undo);
		},
	});
	const b = target?.batch;
	const isBulk = b?.source === "bulk_edit";
	const isCycle = b?.source === "cycle";
	const title =
		target?.action === "discard" ? "Descartar lote" : isCycle ? "Anular ciclo" : "Deshacer lote";
	return (
		<Dialog
			open={target !== null}
			onClose={() => {
				mutation.reset();
				onClose();
			}}
			title={title}
			description={b ? `${describe(b)} · ${formatInteger(b.workOrderCount)} órdenes` : undefined}
			footer={
				<div className="flex w-full flex-wrap justify-end gap-2">
					<Button variant="secondary" onClick={onClose}>
						Volver
					</Button>
					<Button
						variant="danger"
						disabled={mutation.isPending}
						onClick={() => target && mutation.mutate(target)}
					>
						{mutation.isPending ? "Aplicando…" : title}
					</Button>
				</div>
			}
		>
			<div className="flex flex-col gap-4 text-sm">
				{target?.action === "discard" ? (
					<p>
						El lote no se activó, así que sus órdenes nunca aparecieron en la programación. Al
						descartarlo quedan canceladas y ocultas; ninguna se borra.
					</p>
				) : isBulk ? (
					<p>
						Las órdenes que siguen pendientes vuelven a la fecha que tenían antes de la acción
						masiva. Las que ya se realizaron se quedan como están.
					</p>
				) : (
					<p>
						Las órdenes que siguen pendientes pasan a cancelada: no cuentan en los indicadores y
						ninguna se borra. Las que ya se realizaron se conservan y se listan al terminar.
						{b?.source === "cycle" && " El ciclo anterior vuelve a quedar como estaba."}
					</p>
				)}
				{isCycle ? (
					<Field
						label="Motivo"
						value={reason}
						onChange={(e) => setReason(e.target.value)}
						error={
							mutation.error instanceof ApiProblem ? mutation.error.fieldError("reason") : undefined
						}
						hint="Queda en el historial y en la bitácora. Un ciclo anulado no se puede recuperar."
					/>
				) : (
					<p className="text-graphite">Un lote solo se deshace una vez.</p>
				)}
				{mutation.isError && (
					<Message tone="fail" title="No se pudo aplicar">
						{mutation.error instanceof ApiProblem
							? (mutation.error.problem.detail ?? mutation.error.problem.title)
							: "Intenta de nuevo."}
					</Message>
				)}
			</div>
		</Dialog>
	);
}

function ResultMessage({ batch, undo }: { batch: Batch; undo: UndoResult | null }) {
	if (!undo)
		return (
			<Message tone="ok" title="Lote descartado">
				{describe(batch)} quedó descartado. Ninguna de sus órdenes apareció en la programación.
			</Message>
		);
	const changed = undo.cancelled ?? undo.restored ?? 0;
	const verb = undo.restored !== undefined ? "volvieron a sus valores anteriores" : "se cancelaron";
	return (
		<Message
			tone={undo.kept.length ? "caution" : "ok"}
			title={`${batch.source === "cycle" ? "Ciclo anulado" : "Lote deshecho"}: ${formatInteger(changed)} ${changed === 1 ? "orden" : "órdenes"} ${verb}`}
		>
			{undo.kept.length > 0 && (
				<>
					<p>{formatInteger(undo.kept.length)} se conservaron porque ya se habían realizado:</p>
					<ul className="mt-1 list-disc pl-5">
						{undo.kept.slice(0, 10).map((k) => (
							<li key={k.code}>
								<span className="font-mono">{k.code}</span>:{" "}
								{WORK_ORDER_STATUS_LABELS[k.status as WorkOrderStatus] ?? k.status}
							</li>
						))}
					</ul>
				</>
			)}
		</Message>
	);
}
