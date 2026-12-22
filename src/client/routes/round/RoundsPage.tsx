import { CaretRightIcon, MagnifyingGlassIcon, PrinterIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useDeferredValue, useMemo, useState } from "react";
import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import type { WorkOrderQuery } from "../../../shared/schemas/work-orders.ts";
import { dueLabel, todayInBogota } from "../../../shared/work-order/overdue.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { SkeletonList, step } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { OutboxBar } from "../../ui/OutboxBar.tsx";
import { RoundBadge } from "../../ui/RoundBadge.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { useOrders } from "../schedule/api.ts";
import { ClassPicker, type PlaceFilter, SiteSelect } from "../schedule/filters.tsx";

type View = "fill" | "sign" | "signed";
const VIEWS: Record<View, { label: string; query: Partial<WorkOrderQuery>; empty: string }> = {
	fill: {
		label: "Por llenar",
		query: { round: "none", statuses: ["scheduled", "done"], sort: "date", dir: "asc" },
		empty: "Todas las visitas tienen su ronda.",
	},
	sign: {
		label: "Por firmar",
		query: { round: "draft", statuses: ["scheduled", "done"], sort: "date", dir: "asc" },
		empty: "No hay rondas esperando firmas.",
	},
	signed: {
		label: "Firmadas",
		query: { round: "signed", sort: "date", dir: "desc" },
		empty: "Aparecen aquí cuando tienen las firmas de entrega y recibido.",
	},
};

/** Ronda actividades desincrustación (ADR 0029): elegir la visita para llenarla o firmarla. */
export function RoundsPage({ initialView = "fill" }: { initialView?: View }) {
	const [view, setView] = useState<View>(initialView);
	const [assetClass, setAssetClass] = useState<PlaceFilter["assetClass"]>();
	const [siteId, setSiteId] = useState<string>();
	const [text, setText] = useState("");
	const q = useDeferredValue(text.trim());
	const today = todayInBogota();
	const orders = useOrders(
		{ ...VIEWS[view].query, siteId, assetClass, q: q || undefined },
		{ offline: true },
	);
	const items = useMemo(() => orders.data?.pages.flatMap((p) => p.items) ?? [], [orders.data]);
	const total = orders.data?.pages[0]?.total ?? null;
	return (
		<>
			<PageHeader
				guide="round"
				title="Ronda actividades desincrustación"
				eyebrow="Registro de campo"
				actions={
					<Link to="/ronda/informe" className={buttonClasses("secondary")}>
						<PrinterIcon aria-hidden="true" size={18} />
						Informe de rondas
					</Link>
				}
			>
				Equipos revisados, luminometría y firmas de cada visita.
			</PageHeader>
			<div className="flex max-w-5xl flex-col gap-5 px-4 py-6 md:px-8">
				<OutboxBar />
				<Segmented<View>
					legend="Rondas"
					hideLegend
					size="field"
					value={view}
					onChange={setView}
					options={(Object.keys(VIEWS) as View[]).map((v) => ({ value: v, label: VIEWS[v].label }))}
				/>
				<div className="controls flex flex-wrap items-end gap-3">
					<Field
						label="Buscar habitación o equipo"
						type="search"
						size="field"
						inputMode="search"
						placeholder="Por ejemplo, 534"
						className="wide lg:min-w-64 lg:flex-1"
						value={text}
						onChange={(e) => setText(e.target.value)}
					/>
					<SiteSelect size="field" value={siteId} onChange={setSiteId} />
					<ClassPicker size="field" value={assetClass} onChange={setAssetClass} />
				</div>
				{orders.isError ? (
					<Message tone="fail" title="No se pudieron cargar las rondas">
						{orders.error instanceof ApiProblem ? orders.error.problem.detail : "Intente de nuevo."}
					</Message>
				) : orders.isPending ? (
					<SkeletonList label="Cargando las rondas…" />
				) : items.length === 0 ? (
					<EmptyState title={q ? `Sin resultados para «${q}»` : "Nada por aquí"}>
						{q ? "Revise el código o búsquelo en otra pestaña." : VIEWS[view].empty}
					</EmptyState>
				) : (
					<>
						{total !== null && (
							<p className="flex items-center gap-1.5 text-sm text-graphite" aria-live="polite">
								<MagnifyingGlassIcon aria-hidden="true" size={16} />
								{formatInteger(total)} {total === 1 ? "visita" : "visitas"}
							</p>
						)}
						<ul className="flex flex-col gap-2">
							{items.map((o, i) => (
								<li key={o.id} className="rise" style={step(i)}>
									<Link
										to="/ronda/$id"
										params={{ id: o.id }}
										className="surface lift group grid min-h-20 items-center gap-x-4 gap-y-2 p-4 text-ink no-underline sm:grid-cols-[1fr_auto_auto]"
									>
										<span className="flex min-w-0 flex-col">
											<span className="font-mono text-lg leading-tight font-semibold">
												{o.assetCode}
											</span>
											<span className="text-sm lg:truncate">{o.assetName}</span>
											<span className="text-sm text-graphite">
												{o.unitName} · {o.floorName}
											</span>
										</span>
										<span className="flex gap-1.5 text-sm max-sm:flex-wrap max-sm:items-center max-sm:justify-between sm:flex-col sm:items-end">
											<OrderStateBadge status={o.status} scheduledDate={o.scheduledDate} />
											<span className="tabular text-graphite">
												{o.status === "scheduled"
													? dueLabel(o.scheduledDate, today)
													: formatIsoDay(o.scheduledDate)}
											</span>
											{o.round === "draft" && (
												<RoundBadge round={o.round} signatures={o.signatures} />
											)}
										</span>
										<CaretRightIcon
											aria-hidden="true"
											size={20}
											className="text-graphite transition-transform group-hover:translate-x-1 max-sm:hidden"
										/>
									</Link>
								</li>
							))}
						</ul>
						{orders.hasNextPage && (
							<div className="controls">
								<Button
									size="field"
									variant="secondary"
									onClick={() => void orders.fetchNextPage()}
									disabled={orders.isFetchingNextPage}
								>
									Cargar más
								</Button>
							</div>
						)}
					</>
				)}
			</div>
		</>
	);
}
