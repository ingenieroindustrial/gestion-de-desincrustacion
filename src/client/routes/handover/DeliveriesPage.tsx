import { CaretRightIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { formatDateTime } from "../../../shared/format.ts";
import { Button } from "../../ui/Button.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { pendingHandoversQuery } from "./api.ts";

/** Bandeja «Entregas» del receptor: OD de su servicio listas para recibir (ADR 0023). */
export function DeliveriesPage() {
	const { data, error, isPending, refetch } = useQuery(pendingHandoversQuery);
	return (
		<>
			<PageHeader title="Entregas" eyebrow="Por recibir" />
			<div className="flex flex-col gap-4 px-4 py-4 md:px-8">
				{isPending ? (
					<p className="text-graphite">Cargando…</p>
				) : error ? (
					<Message
						tone="fail"
						title="No se pudieron cargar las entregas"
						action={
							<Button variant="secondary" size="field" onClick={() => refetch()}>
								Reintentar
							</Button>
						}
					/>
				) : data.orders.length === 0 ? (
					<EmptyState title="No hay entregas pendientes">
						Cuando Biomédica deje una desincrustación conforme en su servicio, aparecerá aquí para
						que la revise y la firme.
					</EmptyState>
				) : (
					<ul aria-label="Entregas por recibir" className="flex flex-col">
						{data.orders.map((o) => (
							<li key={o.id} className="border-b border-rule">
								<Link
									to="/entrega/$id"
									params={{ id: o.id }}
									className="flex min-h-16 items-center gap-3 py-3 text-ink no-underline"
								>
									<span className="flex min-w-0 flex-1 flex-col">
										<span className="font-semibold">{o.assetName}</span>
										<span className="text-sm text-graphite">
											<span className="font-mono">{o.assetCode}</span> · {o.unit} · lista desde{" "}
											{formatDateTime(o.readySince)}
										</span>
									</span>
									<CaretRightIcon aria-hidden size={20} className="shrink-0 text-graphite" />
								</Link>
							</li>
						))}
					</ul>
				)}
			</div>
		</>
	);
}
