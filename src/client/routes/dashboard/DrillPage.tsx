import { ArrowLeftIcon, CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { formatDateTime, formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Message, EmptyState } from "../../ui/Message.tsx";
import { SkeletonList } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { type DrillItem, type DrillSearch, drillQuery } from "./api.ts";

const LIVE = ["overdue", "signature_pending", "coverage"];

const days = (n: number | undefined) => `${formatInteger(n ?? 0)} ${n === 1 ? "día" : "días"}`;

function measure(metric: string, item: DrillItem) {
	if (metric === "coverage")
		return item.lastVisit ? `Última visita ${formatIsoDay(item.lastVisit)}` : "Sin visitas";
	if (metric === "overdue") return `Vencida hace ${days(item.days)}`;
	if (metric === "signature_pending")
		return item.days ? `Sin firmar hace ${days(item.days)}` : "Realizada hoy";
	return item.detail ?? "";
}

/** Profundización del tablero (§4.7): indicador → órdenes que lo componen → detalle. */
export function DrillPage({ search }: { search: DrillSearch }) {
	const { data, error, isPending } = useQuery(drillQuery(search));
	const { indicador: _i, semana: _s, tramo: _t, ...back } = search;
	const live = LIVE.includes(search.indicador);
	return (
		<div className="flex flex-col">
			<PageHeader
				title={data?.label ?? "Detalle del indicador"}
				eyebrow="Dashboard · detalle"
				actions={
					<Link
						to="/dashboard"
						search={back}
						className="inline-flex items-center gap-1 text-sm font-semibold"
					>
						<ArrowLeftIcon aria-hidden size={16} />
						Volver al Dashboard
					</Link>
				}
			>
				{data && (
					<>
						{data.formula && <span className="block">{data.formula}</span>}
						{!live && (
							<span>
								Programadas del {formatIsoDay(data.from)} al {formatIsoDay(data.to)}
								{search.semana ? " (una semana)" : ""} ·{" "}
							</span>
						)}
						{formatInteger(data.total)} {search.indicador === "coverage" ? "activos" : "órdenes"}
						{data.items.length < data.total
							? `; se muestran las primeras ${data.items.length}`
							: ""}
						. {!live && "Primero las que no cumplen."}
					</>
				)}
			</PageHeader>
			<div className="px-4 py-6 md:px-8">
				{isPending && <SkeletonList label="Buscando órdenes…" />}
				{error && (
					<Message tone="fail" title="No se pudo cargar el detalle">
						{error instanceof ApiProblem ? error.problem.detail : "Intenta de nuevo."}
					</Message>
				)}
				{data && data.items.length === 0 && (
					<EmptyState title="No hay órdenes para mostrar">
						Ninguna orden entra en este cálculo.
					</EmptyState>
				)}
				{data && data.items.length > 0 && (
					<div
						className="surface table-panel overflow-x-auto"
						tabIndex={0}
						role="region"
						aria-label="Órdenes (desplazable)"
					>
						<table className="stack w-full text-sm lg:min-w-[44rem]">
							<caption className="sr-only">{data.label}</caption>
							<thead>
								<tr className="border-b border-rule text-left text-xs text-graphite">
									<th scope="col" className="py-2 pr-3 font-semibold">
										{search.indicador === "coverage" ? "Activo" : "Orden"}
									</th>
									<th scope="col" className="py-2 pr-3 font-semibold">
										Activo y servicio
									</th>
									{search.indicador !== "coverage" && (
										<>
											<th scope="col" className="py-2 pr-3 font-semibold">
												Programada
											</th>
											<th scope="col" className="py-2 pr-3 font-semibold">
												Estado
											</th>
										</>
									)}
									<th scope="col" className="py-2 pr-3 font-semibold">
										Resultado
									</th>
								</tr>
							</thead>
							<tbody>
								{data.items.map((item) => (
									<tr key={item.id ?? item.assetId} className="border-b border-rule align-top">
										<td className="py-2 pr-3 font-mono font-semibold tabular">
											{item.id ? (
												<Link to="/ordenes/$id" params={{ id: item.id }}>
													{item.code}
												</Link>
											) : (
												item.assetCode
											)}
										</td>
										<td data-label="Activo" className="py-2 pr-3">
											<span className="block">{item.assetName}</span>
											<span className="text-xs text-graphite">
												{item.id ? `${item.assetCode} · ` : ""}
												{item.unitName}
											</span>
										</td>
										{search.indicador !== "coverage" && (
											<>
												<td data-label="Programada" className="py-2 pr-3 whitespace-nowrap">
													{item.scheduledDate ? formatIsoDay(item.scheduledDate) : ""}
													{item.doneAt && (
														<span className="block text-xs text-graphite">
															Realizada {formatDateTime(item.doneAt)}
														</span>
													)}
												</td>
												<td data-label="Estado" className="py-2 pr-3">
													{item.status && (
														<OrderStateBadge
															status={item.status}
															scheduledDate={item.scheduledDate}
														/>
													)}
												</td>
											</>
										)}
										<td data-label="Resultado" className="py-2 pr-3">
											<span className="inline-flex items-center gap-1.5">
												{!live &&
													(item.meets ? (
														<CheckCircleIcon aria-hidden className="text-ok" size={16} />
													) : (
														<XCircleIcon aria-hidden className="text-fail" size={16} />
													))}
												{!live && (
													<span
														className={item.meets ? "text-ok" : "font-semibold text-fail-strong"}
													>
														{item.meets ? "Cumple" : "No cumple"}
													</span>
												)}
												<span className="font-mono text-xs text-graphite tabular">
													{measure(search.indicador, item)}
												</span>
											</span>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>
		</div>
	);
}
