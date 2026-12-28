import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { WORK_END, WORK_START } from "../../../shared/round/hours.ts";
import { formatDate, formatTime } from "../../../shared/format.ts";
import { URGENT_KINDS, WORK_ORDER_KIND_LABELS } from "../../../shared/schemas/scheduling.ts";
import { bogotaHhmm, PRIORITIES, PRIORITY_LABELS } from "../../../shared/schemas/work-orders.ts";
import { cancelReasonLabel, isPending } from "../../../shared/work-order/states.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { Select } from "../../ui/Select.tsx";
import { type Asset, type Site, type Unit, useCatalogList } from "../catalog/api.ts";
import { type OrderItem, ORDERS_KEY } from "./api.ts";
import { TeamTag } from "./filters.tsx";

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
	const editable = canWrite && isPending(order.status);
	/** La orden de un ciclo no tiene día propio: solo cambian su prioridad y sus notas (ADR 0046). */
	const inCycle = order.cycleId !== null;
	const [date, setDate] = useState(order.scheduledDate);
	const [start, setStart] = useState(bogotaHhmm(order.windowStart));
	const [end, setEnd] = useState(bogotaHhmm(order.windowEnd));
	const [priority, setPriority] = useState(String(order.priority));
	const [notes, setNotes] = useState(order.notes ?? "");
	const [reason, setReason] = useState("");
	const [notice, setNotice] = useState<string | null>(null);

	const save = useMutation({
		mutationFn: () =>
			api<{ changed: boolean }>(`/work-orders/${order.id}`, {
				method: "PATCH",
				body: {
					...(inCycle ? {} : { scheduledDate: date, windowStart: start, windowEnd: end }),
					priority: Number(priority),
					notes: notes.trim() || null,
				},
			}),
		onSuccess: async (r) => {
			setNotice(r.changed ? "Se guardaron los cambios." : "No había cambios.");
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
						<OrderStateBadge status={order.status} scheduledDate={order.scheduledDate} />
					</dd>
				</div>
				<div>
					<dt className="text-graphite">{inCycle ? "Cierre del ciclo" : "Fecha"}</dt>
					<dd className="tabular-nums">
						{formatDate(`${order.scheduledDate}T12:00:00Z`)}
						{!inCycle && `, ${formatTime(order.windowStart)}–${formatTime(order.windowEnd)}`}
					</dd>
				</div>
				<div>
					<dt className="text-graphite">Tipo</dt>
					<dd>{WORK_ORDER_KIND_LABELS[order.kind]}</dd>
				</div>
				<div>
					<dt className="text-graphite">Asignada a</dt>
					<dd className="pt-1">
						<TeamTag />
					</dd>
				</div>
				<div>
					<dt className="text-graphite">Realizada</dt>
					<dd>
						{order.doneAt
							? `${formatDate(order.doneAt)}${order.doneByName ? `, marcada por ${order.doneByName}` : ""}`
							: "Todavía no"}
					</dd>
				</div>
				{order.status !== "cancelled" && (
					<div className="controls col-span-2 flex flex-wrap gap-2">
						<dt className="sr-only">Ronda</dt>
						<dd className="contents">
							<Link
								to="/ronda/$id"
								params={{ id: order.id }}
								className={buttonClasses("secondary")}
							>
								{order.round === "none" ? "Llenar la ronda" : "Abrir la ronda"}
							</Link>
							<Link to="/ordenes/$id" params={{ id: order.id }} className={buttonClasses("quiet")}>
								Ver historial
							</Link>
						</dd>
					</div>
				)}
				{order.cancelReason && (
					<div className="col-span-2">
						<dt className="text-graphite">Motivo de cancelación</dt>
						<dd>{cancelReasonLabel(order.cancelReason)}</dd>
					</div>
				)}
			</dl>

			{notice && <Message tone="ok" title={notice} />}

			{!editable ? (
				<p className="text-sm text-graphite">
					{canWrite
						? "La orden ya se realizó o se canceló: no se puede mover."
						: "Tu rol solo permite consultar."}
				</p>
			) : (
				<>
					<form
						className="flex flex-col gap-4"
						onSubmit={submit(() => save.mutate())}
						aria-labelledby="od-fecha"
					>
						<h3 id="od-fecha" className="font-semibold">
							{inCycle ? "Prioridad y notas" : "Fecha, horas y prioridad"}
						</h3>
						{!inCycle && (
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
						)}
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

export function NewOrderDialog({
	open,
	onClose,
	initial,
}: {
	open: boolean;
	onClose: () => void;
	/** Sede y fecha ya elegidas, al crearla desde un día del calendario. */
	initial?: { siteId: string; date: string } | undefined;
}) {
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title="Orden puntual"
			description="Para un área que no puede esperar su turno en el ciclo: un alta, un aislamiento o un brote."
		>
			{open && <NewOrderForm onClose={onClose} initial={initial} />}
		</Dialog>
	);
}

function NewOrderForm({
	onClose,
	initial,
}: {
	onClose: () => void;
	initial?: { siteId: string; date: string } | undefined;
}) {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const [siteId, setSiteId] = useState(initial?.siteId ?? "");
	const [unitId, setUnitId] = useState("");
	const [assetId, setAssetId] = useState("");
	const [date, setDate] = useState(initial?.date ?? "");
	const [kind, setKind] = useState<(typeof URGENT_KINDS)[number]>("terminal");
	const [priority, setPriority] = useState("3");
	const [start, setStart] = useState("");
	const [end, setEnd] = useState("");
	const [notes, setNotes] = useState("");
	const assets = useCatalogList<Asset>(`assets:${unitId}`, `/catalog/assets?unitId=${unitId}`);
	// Lo que está dentro de otra área se revisa con la orden de esa área (ADR 0018).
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
					placeholder="Elige la sede"
					options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
					value={siteId}
					onChange={(e) => {
						setSiteId(e.target.value);
						setUnitId("");
						setAssetId("");
					}}
				/>
				<Select
					label="Servicio"
					placeholder="Elige el servicio"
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
				label="Área"
				placeholder={unitId ? "Elige el área" : "Primero elige el servicio"}
				options={options}
				value={assetId}
				onChange={(e) => setAssetId(e.target.value)}
				disabled={!unitId}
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
					options={URGENT_KINDS.map((k) => ({ value: k, label: WORK_ORDER_KIND_LABELS[k] }))}
					value={kind}
					onChange={(e) => setKind(e.target.value as typeof kind)}
				/>
			</div>
			<div className="grid gap-4 sm:grid-cols-3">
				<Field
					label="Desde"
					placeholder={WORK_START}
					value={start}
					onChange={(e) => setStart(e.target.value)}
					error={err?.fieldError("windowStart")}
				/>
				<Field
					label="Hasta"
					placeholder={WORK_END}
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
			<p className="-mt-2 text-sm text-graphite">Sin horas, se usa la jornada de 7:00 a 17:00.</p>
			<Field
				label="Notas"
				value={notes}
				onChange={(e) => setNotes(e.target.value)}
				error={err?.fieldError("notes")}
			/>
			<GeneralError error={create.error} />
			<div className="controls flex flex-wrap gap-3">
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
