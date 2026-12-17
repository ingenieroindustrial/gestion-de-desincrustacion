import {
	CalendarPlusIcon,
	CheckIcon,
	ArrowClockwiseIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { formatDateTime, formatInteger, formatIsoDay, formatRlu } from "../../../shared/format.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { ORDERS_KEY } from "../schedule/api.ts";
import { todayInBogota } from "../schedule/calendar/parts.tsx";

type View = "escaladas" | "no-ejecutadas" | "entregas";
const API_VIEW: Record<View, "escalated" | "not_executed" | "pending_handover"> = {
	escaladas: "escalated",
	"no-ejecutadas": "not_executed",
	entregas: "pending_handover",
};
const VIEW_LABELS: Record<View, string> = {
	escaladas: "Escaladas",
	"no-ejecutadas": "No ejecutadas",
	entregas: "Por entregar",
};

interface FollowUpOrder {
	id: string;
	code: string;
	scheduledDate: string;
	attempt: number;
	reworkCount: number;
	extraAttempts: number;
	maxReworkAttempts: number;
	updatedAt: string;
	asset: { code: string; name: string; class: string };
	unit: string;
	site: string;
	issue?: {
		reason: string;
		detail: string | null;
		suggestedDate: string;
		reportedBy: string;
	} | null;
	failing?: { name: string; rlu: number }[];
	acceptedNonconformity?: boolean;
}

const KEY = ["follow-up"] as const;

function problemText(error: unknown) {
	return error instanceof ApiProblem ? (error.problem.detail ?? error.problem.title) : null;
}

/** Bandejas de Coordinación: escalamientos, novedades y OD listas para entregar (ADR 0022). */
export function FollowUpPage({ view }: { view: View }) {
	const navigate = useNavigate();
	const [notice, setNotice] = useState<{ tone: "ok" | "info"; title: string; text: string } | null>(
		null,
	);
	const [authorizing, setAuthorizing] = useState<FollowUpOrder | null>(null);
	const [accepting, setAccepting] = useState<FollowUpOrder | null>(null);
	const [rescheduling, setRescheduling] = useState<FollowUpOrder | null>(null);
	const counts = useQuery({
		queryKey: [...KEY, "counts"],
		queryFn: () =>
			api<{ escalated: number; not_executed: number; pending_handover: number }>(
				"/follow-up/counts",
			),
	});
	const list = useQuery({
		queryKey: [...KEY, view],
		queryFn: () =>
			api<{ orders: FollowUpOrder[]; truncated: boolean }>(`/follow-up?view=${API_VIEW[view]}`),
	});
	const done = (n: { tone: "ok" | "info"; title: string; text: string }) => {
		setNotice(n);
		void queryClient.invalidateQueries({ queryKey: KEY });
		void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
	};
	const label = (v: View) => {
		const n = counts.data?.[API_VIEW[v]];
		return n === undefined ? VIEW_LABELS[v] : `${VIEW_LABELS[v]} (${formatInteger(n)})`;
	};
	const orders = list.data?.orders ?? [];

	return (
		<>
			<PageHeader title="Seguimiento" eyebrow="Bandejas de Coordinación">
				Lo que espera una decisión suya después del registro en campo de Biomédica.
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-5 md:px-8">
				<div className="w-full max-w-xl">
					<Segmented
						legend="Bandeja"
						options={(["escaladas", "no-ejecutadas", "entregas"] as const).map((v) => ({
							value: v,
							label: label(v),
						}))}
						value={view}
						onChange={(v) => {
							setNotice(null);
							void navigate({ to: "/seguimiento", search: { vista: v } });
						}}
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
					<Message tone="fail" title="No se pudo cargar la bandeja">
						{problemText(list.error) ?? "Revise la conexión e intente de nuevo."}
					</Message>
				)}
				{list.isPending && <p className="text-graphite">Cargando…</p>}
				{list.data && orders.length === 0 && (
					<EmptyState
						title={
							view === "escaladas"
								? "No hay órdenes escaladas"
								: view === "no-ejecutadas"
									? "No hay órdenes sin ejecutar"
									: "No hay órdenes por entregar"
						}
					>
						{view === "escaladas"
							? "Cuando una orden agote los reprocesos permitidos, aparecerá aquí para que decida."
							: view === "no-ejecutadas"
								? "Las novedades que registre Biomédica aparecerán aquí con la fecha sugerida."
								: "Las órdenes con luminometría conforme esperan aquí la firma del servicio."}
					</EmptyState>
				)}
				{view === "entregas" && orders.length > 0 && (
					<p className="text-sm text-graphite">
						La firma del receptor y el acta en PDF llegan en la Fase 3; por ahora estas órdenes
						quedan listas, en orden de llegada.
					</p>
				)}
				<ul className="flex flex-col gap-3">
					{orders.map((o) => (
						<OrderCard
							key={o.id}
							order={o}
							view={view}
							onAuthorize={() => setAuthorizing(o)}
							onAccept={() => setAccepting(o)}
							onReschedule={() => setRescheduling(o)}
						/>
					))}
				</ul>
				{list.data?.truncated && (
					<p className="text-sm text-graphite">Se muestran las primeras 200 órdenes.</p>
				)}
			</div>
			<AuthorizeDialog
				order={authorizing}
				onClose={() => setAuthorizing(null)}
				onDone={(o) => {
					setAuthorizing(null);
					done({
						tone: "ok",
						title: "Se autorizó un intento adicional",
						text: `${o.code} vuelve a reproceso: Biomédica registrará la relimpieza y medirá de nuevo.`,
					});
				}}
			/>
			<AcceptDialog
				order={accepting}
				onClose={() => setAccepting(null)}
				onDone={(o) => {
					setAccepting(null);
					done({
						tone: "info",
						title: "Se aceptó la no conformidad",
						text: `${o.code} pasa a la entrega marcada como no conformidad aceptada; cuenta en los indicadores.`,
					});
				}}
			/>
			<RescheduleDialog
				order={rescheduling}
				onClose={() => setRescheduling(null)}
				onDone={(o, date) => {
					setRescheduling(null);
					done({
						tone: "ok",
						title: "Se reprogramó",
						text: `${o.code} quedó programada para el ${formatIsoDay(date)}. Asigne la cuadrilla en Programación.`,
					});
				}}
			/>
		</>
	);
}

function OrderCard({
	order: o,
	view,
	onAuthorize,
	onAccept,
	onReschedule,
}: {
	order: FollowUpOrder;
	view: View;
	onAuthorize: () => void;
	onAccept: () => void;
	onReschedule: () => void;
}) {
	const titleId = useId();
	return (
		<li
			aria-labelledby={titleId}
			className="flex flex-col gap-3 rounded-md border border-rule bg-paper-raised p-4 shadow-(--shadow-control) md:flex-row md:items-start md:justify-between"
		>
			<div className="flex min-w-0 flex-col gap-1.5">
				<h2 id={titleId} className="font-semibold">
					{o.asset.name}{" "}
					<span className="font-mono text-sm font-normal text-graphite">{o.asset.code}</span>
				</h2>
				<p className="text-sm text-graphite">
					<span className="font-mono">{o.code}</span> · {o.site} · {o.unit} · programada el{" "}
					{formatIsoDay(o.scheduledDate)}
				</p>
				{view === "escaladas" && (
					<>
						<p className="inline-flex items-center gap-1.5 text-sm font-semibold text-fail">
							<WarningIcon aria-hidden size={16} weight="fill" />
							{o.reworkCount} reprocesos de {o.maxReworkAttempts + o.extraAttempts} permitidos
						</p>
						{o.failing && o.failing.length > 0 && (
							<p className="text-sm">
								No conformes en la última medición:{" "}
								{o.failing.map((f) => `${f.name} (${formatRlu(f.rlu)})`).join(" · ")}
							</p>
						)}
					</>
				)}
				{view === "no-ejecutadas" && o.issue && (
					<p className="text-sm">
						<strong>{o.issue.reason}</strong>
						{o.issue.detail ? `: ${o.issue.detail}` : ""} · sugerida para el{" "}
						{formatIsoDay(o.issue.suggestedDate)} · registró {o.issue.reportedBy}
					</p>
				)}
				{view === "entregas" && (
					<p className="text-sm text-graphite">
						Lista desde el {formatDateTime(o.updatedAt)}
						{o.acceptedNonconformity && (
							<strong className="ml-2 font-semibold text-caution">No conformidad aceptada</strong>
						)}
					</p>
				)}
			</div>
			{view === "escaladas" && (
				<div className="flex flex-wrap gap-2 md:shrink-0 md:justify-end">
					<Button variant="secondary" icon={<ArrowClockwiseIcon size={18} />} onClick={onAuthorize}>
						Autorizar intento
					</Button>
					<Button variant="secondary" icon={<CheckIcon size={18} />} onClick={onAccept}>
						Aceptar no conformidad
					</Button>
				</div>
			)}
			{view === "no-ejecutadas" && (
				<div className="flex md:shrink-0">
					<Button icon={<CalendarPlusIcon size={18} />} onClick={onReschedule}>
						Reprogramar
					</Button>
				</div>
			)}
		</li>
	);
}

function AuthorizeDialog({
	order,
	onClose,
	onDone,
}: {
	order: FollowUpOrder | null;
	onClose: () => void;
	onDone: (o: FollowUpOrder) => void;
}) {
	const mutation = useMutation({
		mutationFn: (o: FollowUpOrder) =>
			api(`/work-orders/${o.id}/escalation/authorize`, { method: "POST", body: {} }),
		onSuccess: (_, o) => onDone(o),
	});
	return (
		<Dialog
			open={order !== null}
			onClose={() => {
				mutation.reset();
				onClose();
			}}
			title="Autorizar un intento adicional"
			description={order ? `${order.asset.name} · ${order.code}` : undefined}
			footer={
				<>
					<Button onClick={() => order && mutation.mutate(order)} disabled={mutation.isPending}>
						{mutation.isPending ? "Autorizando…" : "Autorizar intento"}
					</Button>
					<Button variant="quiet" onClick={onClose}>
						Cancelar
					</Button>
				</>
			}
		>
			<div className="flex flex-col gap-4 text-sm">
				<p>
					La orden vuelve a reproceso: el operario relimpia los puntos no conformes y Biomédica los
					mide de nuevo. Si vuelve a fallar, regresará a esta bandeja.
				</p>
				{mutation.error && (
					<Message tone="fail" title="No se pudo autorizar">
						{problemText(mutation.error)}
					</Message>
				)}
			</div>
		</Dialog>
	);
}

function AcceptDialog({
	order,
	onClose,
	onDone,
}: {
	order: FollowUpOrder | null;
	onClose: () => void;
	onDone: (o: FollowUpOrder) => void;
}) {
	const [justification, setJustification] = useState("");
	const id = useId();
	const mutation = useMutation({
		mutationFn: (o: FollowUpOrder) =>
			api(`/work-orders/${o.id}/escalation/accept`, { method: "POST", body: { justification } }),
		onSuccess: (_, o) => {
			setJustification("");
			onDone(o);
		},
	});
	const fieldError =
		mutation.error instanceof ApiProblem ? mutation.error.fieldError("justification") : undefined;
	return (
		<Dialog
			open={order !== null}
			onClose={() => {
				mutation.reset();
				onClose();
			}}
			title="Aceptar la no conformidad"
			description={order ? `${order.asset.name} · ${order.code}` : undefined}
			footer={
				<>
					<Button
						onClick={() => order && mutation.mutate(order)}
						disabled={mutation.isPending || justification.trim().length < 10}
					>
						{mutation.isPending ? "Guardando…" : "Aceptar no conformidad"}
					</Button>
					<Button variant="quiet" onClick={onClose}>
						Cancelar
					</Button>
				</>
			}
		>
			<div className="flex flex-col gap-4">
				<p className="text-sm">
					La orden pasa a la entrega con la marca de no conformidad aceptada. Queda en la bitácora y
					cuenta en los indicadores.
				</p>
				<div className="flex flex-col gap-1.5">
					<label htmlFor={id} className="text-sm font-semibold">
						Justificación
					</label>
					<textarea
						id={id}
						rows={4}
						maxLength={1000}
						value={justification}
						onChange={(e) => setJustification(e.target.value)}
						aria-describedby={`${id}-ayuda`}
						aria-invalid={fieldError ? true : undefined}
						className="rounded-sm border border-control bg-paper-raised px-3 py-2 text-sm focus:outline-none focus-visible:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)]"
					/>
					<p id={`${id}-ayuda`} className="text-xs text-graphite">
						Obligatoria, al menos 10 caracteres. Por ejemplo: necesidad clínica de la cama.
					</p>
					{fieldError && <p className="text-xs font-semibold text-fail">{fieldError}</p>}
				</div>
				{mutation.error && !fieldError && (
					<Message tone="fail" title="No se pudo aceptar">
						{problemText(mutation.error)}
					</Message>
				)}
			</div>
		</Dialog>
	);
}

function RescheduleDialog({
	order,
	onClose,
	onDone,
}: {
	order: FollowUpOrder | null;
	onClose: () => void;
	onDone: (o: FollowUpOrder, date: string) => void;
}) {
	const today = todayInBogota();
	const suggested = order?.issue?.suggestedDate;
	const [date, setDate] = useState<string | null>(null);
	const value = date ?? (suggested && suggested >= today ? suggested : today);
	const mutation = useMutation({
		mutationFn: (o: FollowUpOrder) =>
			api(`/work-orders/${o.id}/reschedule`, { method: "POST", body: { scheduledDate: value } }),
		onSuccess: (_, o) => {
			setDate(null);
			onDone(o, value);
		},
	});
	return (
		<Dialog
			open={order !== null}
			onClose={() => {
				mutation.reset();
				setDate(null);
				onClose();
			}}
			title="Reprogramar la orden"
			description={order ? `${order.asset.name} · ${order.code}` : undefined}
			footer={
				<>
					<Button onClick={() => order && mutation.mutate(order)} disabled={mutation.isPending}>
						{mutation.isPending ? "Reprogramando…" : "Reprogramar"}
					</Button>
					<Button variant="quiet" onClick={onClose}>
						Cancelar
					</Button>
				</>
			}
		>
			<div className="flex flex-col gap-4">
				<Field
					label="Nueva fecha"
					type="date"
					min={today}
					value={value}
					onChange={(e) => setDate(e.target.value)}
					hint={suggested ? `Biomédica sugirió el ${formatIsoDay(suggested)}.` : undefined}
				/>
				<p className="text-sm text-graphite">
					Conserva la ventana horaria. La orden queda programada sin cuadrilla.
				</p>
				{mutation.error && (
					<Message tone="fail" title="No se pudo reprogramar">
						{problemText(mutation.error)}
					</Message>
				)}
			</div>
		</Dialog>
	);
}
