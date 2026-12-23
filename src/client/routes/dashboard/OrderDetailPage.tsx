import {
	ArrowLeftIcon,
	CalendarBlankIcon,
	CheckCircleIcon,
	NotePencilIcon,
	PrinterIcon,
	SealCheckIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { formatDateTime, formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { cancelReasonLabel, type WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Message } from "../../ui/Message.tsx";
import { SkeletonList, step } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { MeetsTag } from "../../ui/StatusTag.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { ORDERS_KEY } from "../schedule/api.ts";
import { TeamTag } from "../schedule/filters.tsx";
import { Panel } from "./DashboardPage.tsx";

interface OrderDetail {
	id: string;
	code: string;
	status: WorkOrderStatus;
	/** De un ciclo: `scheduledDate` es su cierre. */
	cycleId: string | null;
	scheduledDate: string;
	doneAt: string | null;
	doneByName: string | null;
	closedAt: string | null;
	cancelReason: string | null;
	notes: string | null;
	assetCode: string;
	assetName: string;
	unitName: string;
	floorName: string;
	siteName: string;
	hasRound: boolean;
	readings: number;
	failing: number;
	signatures: number;
	timeline: Array<{ action: string; at: string; actor: string | null }>;
	visits: Array<{ date: string; orderId: string | null; code: string | null }>;
}

const ACTIONS: Record<string, string> = {
	"work_order.created": "Orden creada",
	"work_order.updated": "Orden editada",
	"work_order.rescheduled": "Cambio de fecha",
	"work_order.cancelled": "Cancelada",
	"work_order.done": "Marcada como realizada",
	"work_order.pending": "Devuelta a pendiente",
	"round.saved": "Ronda guardada",
	"round.signed": "Ronda firmada",
	"round.signatures_voided": "Firmas anuladas para corregir la ronda",
	"round.addendum": "Adenda a la ronda",
};

/** Un paso de la visita: programada, realizada, ronda firmada. */
function Step({
	i,
	done,
	Icon,
	title,
	children,
}: {
	i: number;
	done: boolean;
	Icon: typeof CheckCircleIcon;
	title: string;
	children: ReactNode;
}) {
	return (
		<li
			className={cx(
				"rise surface flex items-start gap-3 p-4",
				done ? "border-ok/40 bg-ok-wash" : "border-dashed",
			)}
			style={step(i)}
		>
			<Icon
				aria-hidden="true"
				size={24}
				weight={done ? "fill" : "regular"}
				className={done ? "text-ok" : "text-graphite"}
			/>
			<div className="flex min-w-0 flex-col">
				<p className="font-semibold">{title}</p>
				<p className="text-sm text-graphite">{children}</p>
			</div>
		</li>
	);
}

/** Detalle de una orden: en qué va la visita, su ronda, las visitas anteriores y la bitácora. */
export function OrderDetailPage({ id }: { id: string }) {
	const router = useRouter();
	const { data, error, isPending } = useQuery({
		queryKey: [...ORDERS_KEY, "detail", id],
		queryFn: () => api<OrderDetail>(`/orders/${id}`),
	});
	const closed = data?.status === "closed";
	return (
		<div className="flex flex-col">
			<PageHeader
				title={data ? data.assetCode : "Orden"}
				eyebrow={data ? `Orden ${data.code}` : "Detalle de la orden"}
				actions={
					<>
						<Button
							variant="quiet"
							onClick={() => router.history.back()}
							icon={<ArrowLeftIcon size={18} />}
						>
							Volver
						</Button>
						{data && data.status !== "cancelled" && (
							<Link
								to="/ronda/$id"
								params={{ id }}
								className={buttonClasses(closed ? "secondary" : "primary")}
							>
								{closed ? (
									<PrinterIcon aria-hidden="true" size={18} />
								) : (
									<NotePencilIcon aria-hidden="true" size={18} />
								)}
								{closed ? "Ver el informe" : data.hasRound ? "Abrir la ronda" : "Llenar la ronda"}
							</Link>
						)}
					</>
				}
			>
				{data && (
					<span className="flex flex-wrap items-center gap-2">
						<OrderStateBadge status={data.status} scheduledDate={data.scheduledDate} />
						{data.assetName} · {data.unitName} · {data.floorName} · {data.siteName}
					</span>
				)}
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				{isPending && <SkeletonList rows={3} label="Cargando la orden…" />}
				{error && (
					<Message tone="fail" title="No se pudo cargar la orden">
						{error instanceof ApiProblem ? error.problem.detail : "Intenta de nuevo."}
					</Message>
				)}
				{data && (
					<>
						<ol className="grid gap-3 md:grid-cols-3" aria-label="Avance de la visita">
							<Step i={0} done Icon={CalendarBlankIcon} title="Programada">
								{data.cycleId ? "En el ciclo que cierra el" : "Para el"}{" "}
								{formatIsoDay(data.scheduledDate)}
							</Step>
							<Step
								i={1}
								done={data.doneAt !== null}
								Icon={CheckCircleIcon}
								title={data.doneAt ? "Realizada" : "Sin realizar"}
							>
								{data.doneAt
									? `${formatDateTime(data.doneAt)}${data.doneByName ? ` · marcó ${data.doneByName}` : ""}`
									: data.status === "cancelled"
										? "La orden se canceló"
										: "Se marca en Seguimiento Biomédica"}
							</Step>
							<Step
								i={2}
								done={closed}
								Icon={SealCheckIcon}
								title={closed ? "Ronda firmada" : "Ronda sin firmar"}
							>
								{data.closedAt
									? formatDateTime(data.closedAt)
									: data.hasRound
										? `${data.signatures} de 3 firmas`
										: "Aún sin llenar"}
							</Step>
						</ol>
						<div className="grid items-start gap-6 lg:grid-cols-2">
							<Panel title="Datos de la visita">
								<dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
									<dt className="text-graphite">Equipo de trabajo</dt>
									<dd>
										<TeamTag />
									</dd>
									<dt className="text-graphite">Luminometría</dt>
									<dd>
										{data.readings === 0 ? (
											"Sin mediciones"
										) : (
											<span className="flex flex-wrap items-center gap-2">
												<MeetsTag meets={data.failing === 0} />
												{data.failing > 0
													? `${formatInteger(data.failing)} de ${formatInteger(data.readings)} superficies`
													: `${formatInteger(data.readings)} superficies medidas`}
											</span>
										)}
									</dd>
									{data.notes && (
										<>
											<dt className="text-graphite">Notas</dt>
											<dd>{data.notes}</dd>
										</>
									)}
									{data.cancelReason && (
										<>
											<dt className="text-graphite">Motivo</dt>
											<dd>{cancelReasonLabel(data.cancelReason)}</dd>
										</>
									)}
								</dl>
							</Panel>
							<Panel title="Visitas anteriores" note="Las 12 más recientes">
								{data.visits.length === 0 ? (
									<p className="text-sm text-graphite">Esta es la primera visita registrada.</p>
								) : (
									<ol className="flex flex-col text-sm">
										{data.visits.map((v, i) => (
											<li
												key={`${v.date}-${i}`}
												className="flex justify-between gap-3 border-t border-rule py-1.5"
											>
												<span className="font-mono tabular">{formatIsoDay(v.date)}</span>
												{v.orderId ? (
													<Link
														to="/ordenes/$id"
														params={{ id: v.orderId }}
														className="inline-flex min-h-6 items-center"
													>
														{v.code}
													</Link>
												) : (
													<span className="text-graphite">Histórico</span>
												)}
											</li>
										))}
									</ol>
								)}
							</Panel>
						</div>
						<Panel title="Bitácora">
							<ol className="flex flex-col text-sm">
								{data.timeline.map((t, i) => (
									<li
										key={`${t.at}-${i}`}
										className="grid gap-x-3 border-t border-rule py-1.5 sm:grid-cols-[10rem_1fr]"
									>
										<span className="font-mono text-xs text-graphite tabular">
											{formatDateTime(t.at)}
										</span>
										<span>
											{ACTIONS[t.action] ?? t.action}
											{t.actor && <span className="text-graphite"> · {t.actor}</span>}
										</span>
									</li>
								))}
							</ol>
						</Panel>
					</>
				)}
			</div>
		</div>
	);
}
