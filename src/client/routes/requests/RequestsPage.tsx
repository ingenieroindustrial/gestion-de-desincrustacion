import { CheckCircleIcon, PlusIcon, WarningIcon, XCircleIcon } from "@phosphor-icons/react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useEffect, useId, useState } from "react";
import type { Role } from "../../../shared/auth/roles.ts";
import { formatDateTime, formatInteger, formatIsoDay } from "../../../shared/format.ts";
import {
	REQUEST_KIND_LABELS,
	REQUEST_KINDS,
	type RequestKind,
	type RequestStatus,
	suggestedPriority,
} from "../../../shared/schemas/requests.ts";
import { PRIORITIES, PRIORITY_LABELS } from "../../../shared/schemas/work-orders.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Checkbox, Select } from "../../ui/Select.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { ORDERS_KEY } from "../schedule/api.ts";
import { todayInBogota } from "../schedule/calendar/parts.tsx";
import { AssignFields } from "../schedule/OrderDialogs.tsx";

interface RequestItem {
	id: string;
	kind: RequestKind;
	urgent: boolean;
	reason: string;
	status: RequestStatus;
	createdAt: string;
	decidedAt: string | null;
	decisionNote: string | null;
	workOrderId: string | null;
	workOrderCode: string | null;
	scheduledDate: string | null;
	assetId: string;
	assetCode: string;
	assetName: string;
	unitName: string;
	siteId: string;
	siteName: string;
	requestedByName: string;
	decidedByName: string | null;
}

interface RequestPage {
	items: RequestItem[];
	nextOffset: number | null;
	totals: Record<RequestStatus, number>;
}

interface AskableAsset {
	id: string;
	code: string;
	name: string;
	class: "room" | "equipment";
	status: string;
	unitName: string;
	siteName: string;
}

const REQUESTS_KEY = ["requests"] as const;

/** Rótulos de las pestañas: en plural, con el total entre paréntesis. */
const TAB_LABELS: Record<RequestStatus, string> = {
	pending: "Pendientes",
	approved: "Aprobadas",
	rejected: "Rechazadas",
};

const problem = (e: unknown) => (e instanceof ApiProblem ? e : null);
const problemText = (e: unknown) => {
	const p = problem(e);
	if (!p) return null;
	const first = p.problem.errors ? Object.values(p.problem.errors)[0]?.[0] : undefined;
	return first ?? p.problem.detail ?? p.problem.title;
};

async function refresh() {
	await Promise.all([
		queryClient.invalidateQueries({ queryKey: REQUESTS_KEY }),
		queryClient.invalidateQueries({ queryKey: ORDERS_KEY }),
	]);
}

/**
 * Solicitudes ad hoc (§4.2). El jefe de servicio pide y sigue sus pedidos; la
 * coordinación ve la cola de sus sedes, urgentes primero, y aprueba (programa la OD en
 * un paso) o rechaza con un motivo.
 */
export function RequestsPage({ roles }: { roles: Role[] }) {
	const canDecide = roles.some((r) => r === "coordinator" || r === "admin");
	const canAsk = canDecide || roles.includes("requester");
	const [status, setStatus] = useState<RequestStatus>("pending");
	const [asking, setAsking] = useState(false);
	const [approving, setApproving] = useState<RequestItem | null>(null);
	const [rejecting, setRejecting] = useState<RequestItem | null>(null);
	const [notice, setNotice] = useState<{ tone: "ok" | "info"; title: string; text: string } | null>(
		null,
	);
	const list = useQuery({
		queryKey: [...REQUESTS_KEY, status],
		queryFn: () => api<RequestPage>(`/requests?status=${status}`),
		placeholderData: keepPreviousData,
	});
	const totals = list.data?.totals;
	const label = (s: RequestStatus) =>
		totals ? `${TAB_LABELS[s]} (${formatInteger(totals[s])})` : TAB_LABELS[s];

	return (
		<>
			<PageHeader
				title="Solicitudes"
				eyebrow={canDecide ? "Cola de la coordinación" : "Mis pedidos de desincrustación"}
				actions={
					canAsk && (
						<Button icon={<PlusIcon size={18} />} onClick={() => setAsking(true)}>
							Nueva solicitud
						</Button>
					)
				}
			>
				{canDecide
					? "Pedidos ad hoc de los servicios: alta de paciente aislado, brote o derrame. Las urgentes van primero."
					: "Pida una desincrustación por alta de paciente aislado, brote o derrame y siga su estado."}
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-5 md:px-8">
				<div className="w-full max-w-md">
					<Segmented
						legend="Estado"
						options={(["pending", "approved", "rejected"] as const).map((s) => ({
							value: s,
							label: label(s),
						}))}
						value={status}
						onChange={setStatus}
					/>
				</div>
				<div aria-live="polite">
					{notice && (
						<Message tone={notice.tone} title={notice.title}>
							{notice.text}
						</Message>
					)}
				</div>
				{list.isError && (
					<Message tone="fail" title="No se pudieron cargar las solicitudes">
						{problemText(list.error) ?? "Revise la conexión e intente de nuevo."}
					</Message>
				)}
				{list.data && list.data.items.length === 0 && (
					<EmptyState
						title={
							status === "pending"
								? "No hay solicitudes pendientes"
								: `No hay solicitudes ${TAB_LABELS[status].toLowerCase()}`
						}
					>
						{canDecide
							? "Cuando un servicio pida una desincrustación, aparecerá aquí."
							: "Use «Nueva solicitud» para pedir una desincrustación."}
					</EmptyState>
				)}
				<ul className="flex flex-col gap-3">
					{list.data?.items.map((r) => (
						<RequestCard
							key={r.id}
							request={r}
							canDecide={canDecide}
							onApprove={() => setApproving(r)}
							onReject={() => setRejecting(r)}
						/>
					))}
				</ul>
				{list.data?.nextOffset !== null && list.data?.nextOffset !== undefined && (
					<p className="text-sm text-graphite">
						Se muestran las primeras 50. Decida algunas para ver las demás.
					</p>
				)}
			</div>
			<NewRequestDialog
				open={asking}
				onClose={() => setAsking(false)}
				onCreated={(asset) => {
					setAsking(false);
					setStatus("pending");
					setNotice({
						tone: "ok",
						title: "Se envió la solicitud",
						text: `La coordinación ya ve el pedido para ${asset}. Aquí verá cuando la aprueben o rechacen.`,
					});
				}}
			/>
			<ApproveDialog
				request={approving}
				onClose={() => setApproving(null)}
				onDone={(code, date) => {
					setApproving(null);
					setNotice({
						tone: "ok",
						title: "Se aprobó y programó",
						text: `Se creó la orden ${code} para el ${formatIsoDay(date)}.`,
					});
				}}
			/>
			<RejectDialog
				request={rejecting}
				onClose={() => setRejecting(null)}
				onDone={(asset) => {
					setRejecting(null);
					setNotice({
						tone: "info",
						title: "Se rechazó la solicitud",
						text: `El solicitante verá el motivo en su pedido de ${asset}.`,
					});
				}}
			/>
		</>
	);
}

function RequestCard({
	request: r,
	canDecide,
	onApprove,
	onReject,
}: {
	request: RequestItem;
	canDecide: boolean;
	onApprove: () => void;
	onReject: () => void;
}) {
	const titleId = useId();
	return (
		<li
			aria-labelledby={titleId}
			className={cx(
				"flex flex-col gap-3 rounded-md border border-rule bg-paper-raised p-4 shadow-(--shadow-control) md:flex-row md:items-start md:justify-between",
				r.urgent && r.status === "pending" && "border-l-4 border-l-fail",
			)}
		>
			<div className="flex min-w-0 flex-col gap-1.5">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<h2 id={titleId} className="font-semibold">
						{r.assetName}{" "}
						<span className="font-mono text-sm font-normal text-graphite">{r.assetCode}</span>
					</h2>
					{r.urgent && (
						<span className="inline-flex items-center gap-1 text-xs font-semibold text-fail">
							<WarningIcon aria-hidden="true" size={14} weight="fill" />
							Urgente
						</span>
					)}
				</div>
				<p className="text-sm text-graphite">
					{r.unitName} · {r.siteName} · {REQUEST_KIND_LABELS[r.kind]}
				</p>
				<p className="max-w-prose text-sm">{r.reason}</p>
				<p className="text-xs text-graphite tabular-nums">
					Pidió {r.requestedByName}, {formatDateTime(r.createdAt)}
				</p>
				{r.status === "approved" && (
					<p className="flex items-center gap-1.5 text-sm">
						<CheckCircleIcon aria-hidden="true" size={16} weight="fill" className="text-ok" />
						<span>
							Aprobada por {r.decidedByName ?? "la coordinación"}: orden{" "}
							<span className="font-mono">{r.workOrderCode}</span>
							{r.scheduledDate && ` para el ${formatIsoDay(r.scheduledDate)}`}.
						</span>
					</p>
				)}
				{r.status === "rejected" && (
					<p className="flex items-start gap-1.5 text-sm">
						<XCircleIcon
							aria-hidden="true"
							size={16}
							weight="fill"
							className="mt-0.5 shrink-0 text-fail"
						/>
						<span>
							Rechazada por {r.decidedByName ?? "la coordinación"}: {r.decisionNote}
						</span>
					</p>
				)}
			</div>
			{canDecide && r.status === "pending" && (
				<div className="flex shrink-0 flex-wrap gap-2">
					<Button variant="secondary" onClick={onReject}>
						Rechazar
					</Button>
					<Button onClick={onApprove}>Aprobar y programar</Button>
				</div>
			)}
			{canDecide && r.status === "approved" && (
				<Link to="/programacion" className="shrink-0 text-sm font-semibold text-brand">
					Ver en la programación
				</Link>
			)}
		</li>
	);
}

function TextArea({
	label,
	value,
	onChange,
	hint,
	error,
}: {
	label: string;
	value: string;
	onChange: (v: string) => void;
	hint?: string;
	error?: string | null | undefined;
}) {
	const id = useId();
	return (
		<div className="flex flex-col gap-1.5">
			<label htmlFor={id} className="text-sm font-semibold">
				{label}
			</label>
			<textarea
				id={id}
				rows={4}
				value={value}
				maxLength={500}
				onChange={(e) => onChange(e.target.value)}
				aria-describedby={`${id}-ayuda${error ? ` ${id}-error` : ""}`}
				aria-invalid={error ? true : undefined}
				className={cx(
					"rounded-sm border bg-paper-raised px-3 py-2 text-sm focus:outline-none",
					"focus:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)]",
					error ? "border-2 border-fail" : "border-control",
				)}
			/>
			{hint && (
				<p id={`${id}-ayuda`} className="text-xs text-graphite">
					{hint}
				</p>
			)}
			{error && (
				<p id={`${id}-error`} role="alert" className="text-xs font-semibold text-fail">
					{error}
				</p>
			)}
		</div>
	);
}

function NewRequestDialog({
	open,
	onClose,
	onCreated,
}: {
	open: boolean;
	onClose: () => void;
	onCreated: (asset: string) => void;
}) {
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title="Nueva solicitud"
			description="La coordinación la revisa y la programa."
		>
			{open && <NewRequestForm onCreated={onCreated} onCancel={onClose} />}
		</Dialog>
	);
}

function NewRequestForm({
	onCreated,
	onCancel,
}: {
	onCreated: (asset: string) => void;
	onCancel: () => void;
}) {
	const [q, setQ] = useState("");
	const [term, setTerm] = useState("");
	const [asset, setAsset] = useState<AskableAsset | null>(null);
	const [kind, setKind] = useState<RequestKind>("terminal");
	const [urgent, setUrgent] = useState(false);
	const [reason, setReason] = useState("");
	useEffect(() => {
		const t = setTimeout(() => setTerm(q.trim()), 250);
		return () => clearTimeout(t);
	}, [q]);
	const assets = useQuery({
		queryKey: [...REQUESTS_KEY, "assets", term],
		queryFn: () => api<{ items: AskableAsset[] }>(`/requests/assets?q=${encodeURIComponent(term)}`),
		placeholderData: keepPreviousData,
	});
	const create = useMutation({
		mutationFn: () =>
			api<{ id: string }>("/requests", {
				method: "POST",
				body: { assetId: asset?.id ?? "", kind, urgent, reason },
			}),
		onSuccess: async () => {
			await refresh();
			onCreated(asset ? `${asset.name} (${asset.code})` : "el activo");
		},
	});
	const err = problem(create.error);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		create.mutate();
	};
	const kindName = useId();
	const assetName = useId();
	const options = assets.data?.items ?? [];
	return (
		<form onSubmit={submit} className="flex flex-col gap-5" noValidate>
			<fieldset className="flex flex-col gap-2">
				<legend className="mb-1.5 text-sm font-semibold">Lugar o equipo</legend>
				<Field
					label="Buscar por código, nombre o servicio"
					type="search"
					value={q}
					onChange={(e) => setQ(e.target.value)}
					autoComplete="off"
				/>
				{options.length === 0 && assets.isSuccess && (
					<p className="text-sm text-graphite">No hay coincidencias en su servicio.</p>
				)}
				<div className="flex max-h-64 flex-col divide-y divide-rule overflow-y-auto rounded-sm border border-rule">
					{options.map((a) => (
						<label
							key={a.id}
							className={cx(
								"flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2",
								"has-[:focus-visible]:shadow-[inset_0_0_0_2px_var(--color-ink)]",
								asset?.id === a.id ? "bg-highlight" : "hover:bg-paper-sunk",
							)}
						>
							<input
								type="radio"
								name={assetName}
								checked={asset?.id === a.id}
								onChange={() => setAsset(a)}
								className="size-4 shrink-0 accent-brand"
							/>
							<span className="flex min-w-0 flex-col">
								<span className="truncate font-semibold">
									{a.name} <span className="font-mono text-sm font-normal">{a.code}</span>
								</span>
								<span className="truncate text-xs text-graphite">
									{a.unitName} · {a.siteName}
									{a.status !== "active" && " · Fuera de servicio"}
								</span>
							</span>
						</label>
					))}
				</div>
				{err?.fieldError("assetId") && (
					<p role="alert" className="text-xs font-semibold text-fail">
						{err.fieldError("assetId")}
					</p>
				)}
			</fieldset>
			<fieldset className="flex flex-col gap-1">
				<legend className="mb-1.5 text-sm font-semibold">Motivo</legend>
				{REQUEST_KINDS.map((k) => (
					<label key={k} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
						<input
							type="radio"
							name={kindName}
							checked={kind === k}
							onChange={() => setKind(k)}
							className="size-4 accent-brand"
						/>
						{REQUEST_KIND_LABELS[k]}
					</label>
				))}
			</fieldset>
			<Checkbox
				label="Es urgente"
				hint="La coordinación la ve primero en la cola."
				checked={urgent}
				onChange={setUrgent}
			/>
			<TextArea
				label="¿Qué pasó?"
				value={reason}
				onChange={setReason}
				hint="Describa la situación. No escriba nombres, documentos ni datos de pacientes."
				error={err?.fieldError("reason")}
			/>
			{err && !err.problem.errors && (
				<Message tone="fail" title={err.problem.title}>
					{err.problem.detail}
				</Message>
			)}
			<div className="flex flex-wrap gap-2">
				<Button type="submit" disabled={create.isPending || !asset}>
					{create.isPending ? "Enviando…" : "Enviar solicitud"}
				</Button>
				<Button type="button" variant="quiet" onClick={onCancel}>
					Cancelar
				</Button>
			</div>
			{!asset && <p className="text-xs text-graphite">Elija primero el lugar o equipo.</p>}
		</form>
	);
}

function ApproveDialog({
	request,
	onClose,
	onDone,
}: {
	request: RequestItem | null;
	onClose: () => void;
	onDone: (code: string, date: string) => void;
}) {
	return (
		<Dialog
			open={request !== null}
			onClose={onClose}
			title="Aprobar y programar"
			description={request ? `${request.assetName} · ${request.unitName}` : undefined}
		>
			{request && <ApproveForm key={request.id} request={request} onDone={onDone} />}
		</Dialog>
	);
}

function ApproveForm({
	request,
	onDone,
}: {
	request: RequestItem;
	onDone: (code: string, date: string) => void;
}) {
	const [date, setDate] = useState(todayInBogota);
	const [start, setStart] = useState("");
	const [end, setEnd] = useState("");
	const [priority, setPriority] = useState(String(suggestedPriority(request.urgent)));
	const [crewId, setCrewId] = useState("");
	const [assigneeId, setAssigneeId] = useState("");
	const approve = useMutation({
		mutationFn: () =>
			api<{ workOrder: { code: string } }>(`/requests/${request.id}/approve`, {
				method: "POST",
				body: {
					scheduledDate: date,
					...(start ? { windowStart: start } : {}),
					...(end ? { windowEnd: end } : {}),
					priority: Number(priority),
					crewId: crewId || null,
					assigneeId: assigneeId || null,
				},
			}),
		onSuccess: async (r) => {
			await refresh();
			onDone(r.workOrder.code, date);
		},
	});
	const err = problem(approve.error);
	return (
		<form
			className="flex flex-col gap-4"
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				approve.mutate();
			}}
		>
			<div className="flex flex-col gap-1 border-l-4 border-brand bg-paper-sunk px-3 py-2 text-sm">
				<span className="font-semibold">
					{REQUEST_KIND_LABELS[request.kind]}
					{request.urgent && " · Urgente"}
				</span>
				<span>{request.reason}</span>
			</div>
			<Field
				label="Fecha"
				type="date"
				required
				value={date}
				onChange={(e) => setDate(e.target.value)}
				error={err?.fieldError("scheduledDate")}
			/>
			<div className="grid grid-cols-2 gap-3">
				<Field
					label="Inicio"
					type="time"
					value={start}
					onChange={(e) => setStart(e.target.value)}
					hint="Vacío: la ventana del servicio."
				/>
				<Field
					label="Fin"
					type="time"
					value={end}
					onChange={(e) => setEnd(e.target.value)}
					error={err?.fieldError("windowEnd")}
				/>
			</div>
			<Select
				label="Prioridad"
				value={priority}
				onChange={(e) => setPriority(e.target.value)}
				options={PRIORITIES.map((p) => ({ value: String(p), label: PRIORITY_LABELS[p] }))}
				hint={request.urgent ? "Se propone alta porque la pidieron urgente." : undefined}
			/>
			<AssignFields
				siteId={request.siteId}
				crewId={crewId}
				assigneeId={assigneeId}
				setCrewId={setCrewId}
				setAssigneeId={setAssigneeId}
				error={err}
			/>
			{err && (!err.problem.errors || err.fieldError("assetId")) && (
				<Message tone="fail" title={err.problem.title}>
					{err.fieldError("assetId") ?? err.problem.detail}
				</Message>
			)}
			<div>
				<Button type="submit" disabled={approve.isPending}>
					{approve.isPending ? "Programando…" : "Crear la orden"}
				</Button>
			</div>
		</form>
	);
}

function RejectDialog({
	request,
	onClose,
	onDone,
}: {
	request: RequestItem | null;
	onClose: () => void;
	onDone: (asset: string) => void;
}) {
	return (
		<Dialog
			open={request !== null}
			onClose={onClose}
			title="Rechazar la solicitud"
			description={request ? `${request.assetName} · ${request.unitName}` : undefined}
		>
			{request && <RejectForm key={request.id} request={request} onDone={onDone} />}
		</Dialog>
	);
}

function RejectForm({
	request,
	onDone,
}: {
	request: RequestItem;
	onDone: (asset: string) => void;
}) {
	const [note, setNote] = useState("");
	const reject = useMutation({
		mutationFn: () => api(`/requests/${request.id}/reject`, { method: "POST", body: { note } }),
		onSuccess: async () => {
			await refresh();
			onDone(request.assetName);
		},
	});
	const err = problem(reject.error);
	return (
		<form
			className="flex flex-col gap-4"
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				reject.mutate();
			}}
		>
			<TextArea
				label="Motivo del rechazo"
				value={note}
				onChange={setNote}
				hint="El solicitante lo verá en su pedido."
				error={err?.fieldError("note") ?? (err && !err.problem.errors ? err.problem.detail : null)}
			/>
			<div>
				<Button type="submit" variant="danger" disabled={reject.isPending}>
					{reject.isPending ? "Rechazando…" : "Rechazar la solicitud"}
				</Button>
			</div>
		</form>
	);
}
