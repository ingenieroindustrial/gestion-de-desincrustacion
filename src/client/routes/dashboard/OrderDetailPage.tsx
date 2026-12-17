import { ArrowLeftIcon, FilePdfIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import type { Band } from "../../../shared/bands/evaluate.ts";
import { formatDateTime, formatIsoDay, formatRlu } from "../../../shared/format.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import { buttonClasses } from "../../ui/Button.tsx";
import { Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { StatusTag } from "../../ui/StatusTag.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { Panel } from "./DashboardPage.tsx";

interface OrderDetail {
	order: {
		id: string;
		code: string;
		status: WorkOrderStatus;
		kind: string;
		scheduledDate: string;
		attempt: number;
		reworkCount: number;
	};
	asset: {
		code: string;
		name: string;
		typeName: string;
		unit: string;
		floor: string;
		site: string;
	};
	execution: { executedBy: string; capturedAt: string; notes: string | null } | null;
	equipment: Array<{
		assetCode: string;
		name: string;
		stage: string;
		physicalState: string;
		functionalState: string;
		unfit: boolean;
		capturedAt: string;
	}>;
	readings: Array<{
		attempt: number;
		checkpointId: string;
		checkpoint: string;
		rlu: number;
		band: Band;
		passMax: number;
		cautionMax: number | null;
		luminometer: string;
		measuredBy: string;
		measuredAt: string;
	}>;
	acceptance: { acceptedBy: string; justification: string; acceptedAt: string } | null;
	rejections: Array<{ reason: string; receiverName: string | null; signedAt: string }>;
	addenda: Array<{ id: string; reason: string; body: string; signedBy: string; signedAt: string }>;
	schedule: {
		windowStart: string;
		windowEnd: string;
		closedAt: string | null;
		cancelReason: string | null;
		notes: string | null;
		crew: string | null;
		assignee: string | null;
	};
	certificate: { code: string; status: "pending" | "ready"; signedAt: string } | null;
	timeline: Array<{ action: string; at: string; actor: string | null }>;
}

const ACTIONS: Record<string, string> = {
	"work_order.created": "Orden creada",
	"work_order.assigned": "Asignada",
	"work_order.updated": "Orden editada",
	"work_order.rescheduled": "Reprogramada",
	"work_order.cancelled": "Cancelada",
	"work_order.register_execution": "Ejecución registrada",
	"work_order.report_issue": "Novedad reportada",
	"work_order.photo_added": "Foto agregada",
	"work_order.finish_rework": "Relimpieza registrada",
	"work_order.authorize_extra_attempt": "Intento extra autorizado",
	"work_order.accept_nonconformity": "No conformidad aceptada",
	"work_order.reverify_equipment": "Equipo reverificado",
	"work_order.handover_signed": "Entrega firmada",
	"work_order.handover_rejected": "Entrega rechazada",
	"work_order.addendum": "Adenda",
};

const STAGES: Record<string, string> = { execution: "Ejecución", reverification: "Reverificación" };

/** Detalle de solo lectura de una orden: el último paso de la profundización del tablero. */
export function OrderDetailPage({ id }: { id: string }) {
	const router = useRouter();
	const { data, error, isPending } = useQuery({
		queryKey: ["orders", "detail", id],
		queryFn: () => api<OrderDetail>(`/orders/${id}`),
	});
	const attempts = [...new Set(data?.readings.map((r) => r.attempt) ?? [])].sort((a, b) => a - b);
	return (
		<div className="flex flex-col">
			<PageHeader
				title={data ? `Orden ${data.order.code}` : "Orden"}
				eyebrow="Detalle de la orden"
				actions={
					<>
						<button
							type="button"
							onClick={() => router.history.back()}
							className="inline-flex items-center gap-1 text-sm font-semibold text-brand"
						>
							<ArrowLeftIcon aria-hidden size={16} />
							Volver
						</button>
						{data?.certificate?.status === "ready" && (
							<a
								href={`/api/v1/handover/orders/${id}/certificate.pdf`}
								target="_blank"
								rel="noreferrer"
								className={buttonClasses("secondary", "desk")}
							>
								<FilePdfIcon aria-hidden size={18} />
								Ver acta de entrega
							</a>
						)}
					</>
				}
			>
				{data && (
					<span className="flex flex-wrap items-center gap-2">
						<OrderStateBadge status={data.order.status} />
						{data.asset.code} · {data.asset.name} · {data.asset.unit} · {data.asset.site}
					</span>
				)}
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				{isPending && <p className="text-graphite">Cargando la orden…</p>}
				{error && (
					<Message tone="fail" title="No se pudo cargar la orden">
						{error instanceof ApiProblem ? error.problem.detail : "Intente de nuevo."}
					</Message>
				)}
				{data && (
					<>
						<div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
							<Panel title="Programación">
								<dl className="grid grid-cols-[9rem_1fr] gap-x-4 gap-y-1.5 text-sm">
									<dt className="text-graphite">Fecha</dt>
									<dd>{formatIsoDay(data.order.scheduledDate)}</dd>
									<dt className="text-graphite">Ventana</dt>
									<dd>
										{formatDateTime(data.schedule.windowStart)} a{" "}
										{formatDateTime(data.schedule.windowEnd)}
									</dd>
									<dt className="text-graphite">Cuadrilla</dt>
									<dd>{data.schedule.crew ?? "Sin cuadrilla"}</dd>
									<dt className="text-graphite">Responsable</dt>
									<dd>{data.schedule.assignee ?? "Sin asignar"}</dd>
									<dt className="text-graphite">Cierre</dt>
									<dd>
										{data.schedule.closedAt ? formatDateTime(data.schedule.closedAt) : "Abierta"}
									</dd>
									<dt className="text-graphite">Reprocesos</dt>
									<dd className="font-mono tabular">{data.order.reworkCount}</dd>
									{data.schedule.notes && (
										<>
											<dt className="text-graphite">Notas</dt>
											<dd>{data.schedule.notes}</dd>
										</>
									)}
								</dl>
							</Panel>
							<Panel title="Ejecución y equipos">
								{data.execution ? (
									<p className="text-sm">
										Registrada por {data.execution.executedBy} el{" "}
										{formatDateTime(data.execution.capturedAt)}.
										{data.execution.notes && (
											<span className="block text-graphite">{data.execution.notes}</span>
										)}
									</p>
								) : (
									<p className="text-sm text-graphite">Aún sin ejecución registrada.</p>
								)}
								{data.equipment.length > 0 && (
									<ul className="flex flex-col gap-1 text-sm">
										{data.equipment.map((e) => (
											<li
												key={`${e.assetCode}-${e.stage}-${e.capturedAt}`}
												className="border-t border-rule pt-1"
											>
												<span className="font-semibold">{e.name}</span>{" "}
												<span className="text-graphite">
													· {STAGES[e.stage] ?? e.stage} · {e.physicalState} · {e.functionalState}
												</span>
												{e.unfit && (
													<span className="font-semibold text-fail-strong"> · No apto</span>
												)}
											</li>
										))}
									</ul>
								)}
								{data.acceptance && (
									<Message tone="caution" title="No conformidad aceptada por Coordinación">
										{data.acceptance.acceptedBy}, {formatDateTime(data.acceptance.acceptedAt)}:{" "}
										{data.acceptance.justification}
									</Message>
								)}
							</Panel>
						</div>

						<Panel
							title="Luminometría"
							note={attempts.length ? `${attempts.length} intento(s)` : undefined}
						>
							{attempts.length === 0 ? (
								<p className="text-sm text-graphite">Sin lecturas.</p>
							) : (
								attempts.map((attempt) => (
									<table key={attempt} className="w-full text-sm">
										<caption className="pb-1 text-left text-xs font-semibold text-graphite">
											Intento {attempt}
										</caption>
										<thead>
											<tr className="text-left text-2xs text-graphite">
												<th scope="col" className="font-semibold">
													Punto
												</th>
												<th scope="col" className="text-right font-semibold">
													RLU
												</th>
												<th scope="col" className="pl-3 font-semibold">
													Resultado
												</th>
												<th scope="col" className="font-semibold">
													Luminómetro
												</th>
											</tr>
										</thead>
										<tbody>
											{data.readings
												.filter((r) => r.attempt === attempt)
												.map((r) => (
													<tr key={`${attempt}-${r.checkpointId}`} className="border-t border-rule">
														<th scope="row" className="py-1.5 text-left font-normal">
															{r.checkpoint}
														</th>
														<td className="py-1.5 text-right font-mono font-semibold tabular">
															{formatRlu(r.rlu)}
														</td>
														<td className="py-1.5 pl-3">
															<StatusTag band={r.band} />
														</td>
														<td className="py-1.5 text-xs text-graphite">{r.luminometer}</td>
													</tr>
												))}
										</tbody>
									</table>
								))
							)}
						</Panel>

						<Panel title="Bitácora">
							<ol className="flex flex-col text-sm">
								{data.timeline.map((t, i) => (
									<li
										key={`${t.at}-${i}`}
										className="grid grid-cols-[10rem_1fr] gap-3 border-t border-rule py-1.5"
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
								{data.rejections.map((r) => (
									<li
										key={r.signedAt}
										className="grid grid-cols-[10rem_1fr] gap-3 border-t border-rule py-1.5"
									>
										<span className="font-mono text-xs text-graphite tabular">
											{formatDateTime(r.signedAt)}
										</span>
										<span>Entrega rechazada: {r.reason}</span>
									</li>
								))}
								{data.addenda.map((a) => (
									<li
										key={a.id}
										className="grid grid-cols-[10rem_1fr] gap-3 border-t border-rule py-1.5"
									>
										<span className="font-mono text-xs text-graphite tabular">
											{formatDateTime(a.signedAt)}
										</span>
										<span>
											Adenda de {a.signedBy}: {a.body}
										</span>
									</li>
								))}
							</ol>
							{data.certificate && (
								<p className="text-xs text-graphite">
									Acta {data.certificate.code} ·{" "}
									<Link to="/verificar/$code" params={{ code: data.certificate.code }}>
										verificación pública
									</Link>
								</p>
							)}
						</Panel>
					</>
				)}
			</div>
		</div>
	);
}
