import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { formatDate, formatTime } from "../../../shared/format.ts";
import {
	WORK_ORDER_KIND_LABELS,
	WORK_ORDER_KINDS,
	type WorkOrderKind,
} from "../../../shared/schemas/scheduling.ts";
import { bogotaHhmm, PRIORITIES, PRIORITY_LABELS } from "../../../shared/schemas/work-orders.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { Select } from "../../ui/Select.tsx";
import { type Asset, type Site, type Unit, useCatalogList } from "../catalog/api.ts";
import { type OrderItem, ORDERS_KEY, useAssignees } from "./api.ts";

const refresh = () => queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
const problem = (e: unknown) => (e instanceof ApiProblem ? e : null);

function GeneralError({ error }: { error: unknown }) {
	const p = problem(error);
	if (!p || p.problem.errors) return null;
	return (
		<Message tone="fail" title={p.problem.title}>
			{p.problem.detail}
		</Message>
	);
}

/** Cuadrilla y operario, con los operarios de la cuadrilla elegida primero. */
export function AssignFields({
	siteId,
	crewId,
	assigneeId,
	setCrewId,
	setAssigneeId,
	error,
}: {
	siteId: string | null;
	crewId: string;
	assigneeId: string;
	setCrewId: (v: string) => void;
	setAssigneeId: (v: string) => void;
	error: ApiProblem | null;
}) {
	const assignees = useAssignees();
	const crews = (assignees.data?.crews ?? []).filter((c) => !siteId || c.siteId === siteId);
	const operators = [...(assignees.data?.operators ?? [])].sort(
		(a, b) =>
			Number(b.crewIds.includes(crewId)) - Number(a.crewIds.includes(crewId)) ||
			a.fullName.localeCompare(b.fullName, "es"),
	);
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			<Select
				label="Cuadrilla"
				placeholder="Sin cuadrilla"
				options={crews.map((c) => ({ value: c.id, label: c.name }))}
				value={crewId}
				onChange={(e) => setCrewId(e.target.value)}
				error={error?.fieldError("crewId")}
			/>
			<Select
				label="Operario"
				placeholder="Sin operario"
				options={operators.map((o) => ({ value: o.id, label: o.fullName }))}
				value={assigneeId}
				onChange={(e) => setAssigneeId(e.target.value)}
				error={error?.fieldError("assigneeId")}
			/>
		</div>
	);
}

// ── Detalle y edición ──────────────────────────────────────────────────

export function OrderDialog({
	order,
	canWrite,
	onClose,
}: {
	order: OrderItem | null;
	canWrite: boolean;
	onClose: () => void;
}) {
	return (
		<Dialog
			open={order !== null}
			onClose={onClose}
			title={order ? `Orden ${order.code}` : ""}
			description={
				order ? `${order.assetCode} · ${order.assetName} · ${order.unitName}` : undefined
			}
		>
			{order && <OrderDetail key={order.id} order={order} canWrite={canWrite} onClose={onClose} />}
		</Dialog>
	);
}

function OrderDetail({
	order,
	canWrite,
	onClose,
}: {
	order: OrderItem;
	canWrite: boolean;
	onClose: () => void;
}) {
	const editable = canWrite && (order.status === "scheduled" || order.status === "assigned");
	const [date, setDate] = useState(order.scheduledDate);
	const [start, setStart] = useState(bogotaHhmm(order.windowStart));
	const [end, setEnd] = useState(bogotaHhmm(order.windowEnd));
	const [priority, setPriority] = useState(String(order.priority));
	const [notes, setNotes] = useState(order.notes ?? "");
	const [crewId, setCrewId] = useState(order.crewId ?? "");
	const [assigneeId, setAssigneeId] = useState(order.assigneeId ?? "");
	const [reason, setReason] = useState("");
	const [notice, setNotice] = useState<string | null>(null);

	const save = useMutation({
		mutationFn: () =>
			api<{ changed: boolean }>(`/work-orders/${order.id}`, {
				method: "PATCH",
				body: {
					scheduledDate: date,
					windowStart: start,
					windowEnd: end,
					priority: Number(priority),
					notes: notes.trim() || null,
				},
			}),
		onSuccess: async (r) => {
			setNotice(r.changed ? "Se guardaron los cambios." : "No había cambios.");
			await refresh();
		},
	});
	const assign = useMutation({
		mutationFn: () =>
			api(`/work-orders/${order.id}/assign`, {
				method: "POST",
				body: { crewId: crewId || null, assigneeId: assigneeId || null },
			}),
		onSuccess: async () => {
			setNotice("Se guardó la asignación.");
			await refresh();
		},
	});
	const cancel = useMutation({
		mutationFn: () => api(`/work-orders/${order.id}/cancel`, { method: "POST", body: { reason } }),
		onSuccess: async () => {
			await refresh();
			onClose();
		},
	});
	const submit = (fn: () => void) => (e: FormEvent) => {
		e.preventDefault();
		setNotice(null);
		fn();
	};

	return (
		<div className="flex flex-col gap-6">
			<dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
				<div className="col-span-2 flex items-center gap-2">
					<dt className="sr-only">Estado</dt>
					<dd>
						<OrderStateBadge status={order.status} />
					</dd>
				</div>
				<div>
					<dt className="text-graphite">Fecha</dt>
					<dd className="tabular-nums">
						{formatDate(`${order.scheduledDate}T12:00:00Z`)}, {formatTime(order.windowStart)}–
						{formatTime(order.windowEnd)}
					</dd>
				</div>
				<div>
					<dt className="text-graphite">Tipo</dt>
					<dd>{WORK_ORDER_KIND_LABELS[order.kind]}</dd>
				</div>
				<div>
					<dt className="text-graphite">Asignada a</dt>
					<dd>
						{[order.crewName, order.assigneeName].filter(Boolean).join(" · ") || "Sin asignar"}
					</dd>
				</div>
				{(order.status === "pending_handover" || order.status === "closed") && (
					<div className="col-span-2">
						<dt className="sr-only">Entrega</dt>
						<dd>
							<Link
								to="/entrega/$id"
								params={{ id: order.id }}
								className="font-semibold text-brand underline underline-offset-4"
							>
								{order.status === "closed" ? "Ver entrega, acta y adendas" : "Abrir la entrega"}
							</Link>
						</dd>
					</div>
				)}
				{order.cancelReason && (
					<div className="col-span-2">
						<dt className="text-graphite">Motivo de cancelación</dt>
						<dd>
							{order.cancelReason === "batch_undone"
								? "Se deshizo el lote que la creó."
								: order.cancelReason}
						</dd>
					</div>
				)}
			</dl>

			{notice && <Message tone="ok" title={notice} />}

			{!editable ? (
				<p className="text-sm text-graphite">
					{canWrite
						? "La orden ya empezó o terminó: no se puede mover ni reasignar."
						: "Su rol solo permite consultar."}
				</p>
			) : (
				<>
					<form
						className="flex flex-col gap-4"
						onSubmit={submit(() => save.mutate())}
						aria-labelledby="od-fecha"
					>
						<h3 id="od-fecha" className="font-semibold">
							Fecha, ventana y prioridad
						</h3>
						<div className="grid gap-4 sm:grid-cols-3">
							<Field
								label="Fecha"
								type="date"
								value={date}
								onChange={(e) => setDate(e.target.value)}
								error={problem(save.error)?.fieldError("scheduledDate")}
							/>
							<Field
								label="Desde"
								placeholder="HH:MM"
								value={start}
								onChange={(e) => setStart(e.target.value)}
								error={problem(save.error)?.fieldError("windowStart")}
							/>
							<Field
								label="Hasta"
								placeholder="HH:MM"
								value={end}
								onChange={(e) => setEnd(e.target.value)}
								error={problem(save.error)?.fieldError("windowEnd")}
							/>
						</div>
						<Select
							label="Prioridad"
							options={PRIORITIES.map((p) => ({ value: String(p), label: PRIORITY_LABELS[p] }))}
							value={priority}
							onChange={(e) => setPriority(e.target.value)}
						/>
						<Field
							label="Notas"
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
							error={problem(save.error)?.fieldError("notes")}
						/>
						<GeneralError error={save.error} />
						<div>
							<Button type="submit" disabled={save.isPending}>
								Guardar cambios
							</Button>
						</div>
					</form>

					<form
						className="flex flex-col gap-4 border-t border-rule pt-5"
						onSubmit={submit(() => assign.mutate())}
						aria-labelledby="od-asignar"
					>
						<h3 id="od-asignar" className="font-semibold">
							Asignación
						</h3>
						<AssignFields
							siteId={order.siteId}
							crewId={crewId}
							assigneeId={assigneeId}
							setCrewId={setCrewId}
							setAssigneeId={setAssigneeId}
							error={problem(assign.error)}
						/>
						<GeneralError error={assign.error} />
						<div>
							<Button type="submit" variant="secondary" disabled={assign.isPending}>
								{order.status === "scheduled" ? "Asignar" : "Reasignar"}
							</Button>
						</div>
					</form>

					<form
						className="flex flex-col gap-4 border-t border-rule pt-5"
						onSubmit={submit(() => cancel.mutate())}
						aria-labelledby="od-cancelar"
					>
						<h3 id="od-cancelar" className="font-semibold">
							Cancelar la orden
						</h3>
						<Field
							label="Motivo"
							hint="Queda en la bitácora. Una orden cancelada no se puede reactivar."
							value={reason}
							onChange={(e) => setReason(e.target.value)}
							error={problem(cancel.error)?.fieldError("reason")}
						/>
						<GeneralError error={cancel.error} />
						<div>
							<Button type="submit" variant="danger" disabled={cancel.isPending}>
								Cancelar orden
							</Button>
						</div>
					</form>
				</>
			)}
		</div>
	);
}

// ── Nueva orden manual ──────────────────────────────────────────────────

export function NewOrderDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title="Nueva orden"
			description="Programación manual de un activo."
		>
			{open && <NewOrderForm onClose={onClose} />}
		</Dialog>
	);
}

function NewOrderForm({ onClose }: { onClose: () => void }) {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const [siteId, setSiteId] = useState("");
	const [unitId, setUnitId] = useState("");
	const [assetId, setAssetId] = useState("");
	const [date, setDate] = useState("");
	const [kind, setKind] = useState<WorkOrderKind>("scheduled");
	const [priority, setPriority] = useState("3");
	const [start, setStart] = useState("");
	const [end, setEnd] = useState("");
	const [crewId, setCrewId] = useState("");
	const [assigneeId, setAssigneeId] = useState("");
	const [notes, setNotes] = useState("");
	const assets = useCatalogList<Asset>(`assets:${unitId}`, `/catalog/assets?unitId=${unitId}`);
	const unit = units.data?.find((u) => u.id === unitId);
	// Los equipos ubicados en una habitación se revisan en la OD de la habitación (ADR 0018).
	const options = unitId
		? (assets.data ?? [])
				.filter((a) => a.status === "active" && !(a.class === "equipment" && a.roomId))
				.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))
		: [];

	const create = useMutation({
		mutationFn: () =>
			api<{ code: string }>("/work-orders", {
				method: "POST",
				body: {
					assetId,
					scheduledDate: date,
					kind,
					priority: Number(priority),
					...(start ? { windowStart: start } : {}),
					...(end ? { windowEnd: end } : {}),
					crewId: crewId || null,
					assigneeId: assigneeId || null,
					notes: notes.trim() || null,
				},
			}),
		onSuccess: async () => {
			await refresh();
			onClose();
		},
	});
	const err = problem(create.error);

	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={(e) => {
				e.preventDefault();
				create.mutate();
			}}
		>
			<div className="grid gap-4 sm:grid-cols-2">
				<Select
					label="Sede"
					placeholder="Elija la sede"
					options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
					value={siteId}
					onChange={(e) => {
						setSiteId(e.target.value);
						setUnitId("");
						setAssetId("");
						setCrewId("");
					}}
				/>
				<Select
					label="Servicio"
					placeholder="Elija el servicio"
					options={(units.data ?? [])
						.filter((u) => u.siteId === siteId)
						.map((u) => ({ value: u.id, label: u.name }))}
					value={unitId}
					onChange={(e) => {
						setUnitId(e.target.value);
						setAssetId("");
					}}
					disabled={!siteId}
				/>
			</div>
			<Select
				label="Activo"
				placeholder={unitId ? "Elija el activo" : "Primero elija el servicio"}
				options={options}
				value={assetId}
				onChange={(e) => setAssetId(e.target.value)}
				disabled={!unitId}
				hint="Los equipos que están en una habitación se revisan en la orden de la habitación."
				error={err?.fieldError("assetId")}
			/>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field
					label="Fecha"
					type="date"
					value={date}
					onChange={(e) => setDate(e.target.value)}
					error={err?.fieldError("scheduledDate")}
				/>
				<Select
					label="Tipo"
					options={WORK_ORDER_KINDS.map((k) => ({ value: k, label: WORK_ORDER_KIND_LABELS[k] }))}
					value={kind}
					onChange={(e) => setKind(e.target.value as WorkOrderKind)}
				/>
			</div>
			<div className="grid gap-4 sm:grid-cols-3">
				<Field
					label="Desde"
					placeholder={unit?.windowStart ?? "HH:MM"}
					value={start}
					onChange={(e) => setStart(e.target.value)}
					error={err?.fieldError("windowStart")}
				/>
				<Field
					label="Hasta"
					placeholder={unit?.windowEnd ?? "HH:MM"}
					value={end}
					onChange={(e) => setEnd(e.target.value)}
					error={err?.fieldError("windowEnd")}
				/>
				<Select
					label="Prioridad"
					options={PRIORITIES.map((p) => ({ value: String(p), label: PRIORITY_LABELS[p] }))}
					value={priority}
					onChange={(e) => setPriority(e.target.value)}
				/>
			</div>
			<p className="-mt-2 text-sm text-graphite">Sin horas, se usa la ventana del servicio.</p>
			<AssignFields
				siteId={siteId || null}
				crewId={crewId}
				assigneeId={assigneeId}
				setCrewId={setCrewId}
				setAssigneeId={setAssigneeId}
				error={err}
			/>
			<Field
				label="Notas"
				value={notes}
				onChange={(e) => setNotes(e.target.value)}
				error={err?.fieldError("notes")}
			/>
			<GeneralError error={create.error} />
			<div className="flex flex-wrap gap-3">
				<Button type="submit" disabled={create.isPending}>
					Crear orden
				</Button>
				<Button type="button" variant="quiet" onClick={onClose}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}
