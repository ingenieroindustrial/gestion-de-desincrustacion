import { MagnifyingGlassIcon, PrinterIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { formatInteger } from "../../../shared/format.ts";
import { monthRange } from "../../../shared/scheduling/days.ts";
import type { WorkOrderQuery } from "../../../shared/schemas/work-orders.ts";
import { todayInBogota } from "../../../shared/work-order/overdue.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { SkeletonList } from "../../ui/motion.tsx";
import { OutboxBar } from "../../ui/OutboxBar.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { useOrders } from "../schedule/api.ts";
import { SiteSelect } from "../schedule/filters.tsx";
import type { QuickSaved } from "./QuickRound.tsx";
import { RoundRow } from "./RoundRow.tsx";
import { useCanFillRounds } from "./useRoundEditor.ts";

type View = "fill" | "sign" | "review" | "signed";
const VIEWS: Record<
	View,
	{ label: string; hint: string; query: Partial<WorkOrderQuery>; empty: string }
> = {
	fill: {
		label: "Por llenar",
		hint: "Equipos y luminometría",
		query: { round: "none", statuses: ["scheduled", "done"], sort: "date", dir: "asc" },
		empty: "Todas las visitas tienen su ronda.",
	},
	sign: {
		label: "Por firmar",
		hint: "Entregado y recibido",
		query: { round: "draft", statuses: ["scheduled", "done"], sort: "date", dir: "asc" },
		empty: "No hay rondas esperando firmas.",
	},
	review: {
		label: "Por revisar",
		hint: "Firma de revisado",
		query: { round: "review", sort: "date", dir: "asc" },
		empty: "Aparecen aquí cuando ya firmaron quien entrega y quien recibe.",
	},
	signed: {
		label: "Firmadas",
		hint: "Las tres firmas",
		query: { round: "signed", sort: "date", dir: "desc" },
		empty: "Aparecen aquí cuando tienen las tres firmas.",
	},
};

/** Ronda actividades desincrustación (ADR 0029): elegir la visita para llenarla o firmarla. */
export function RoundsPage({ initialView = "fill" }: { initialView?: View }) {
	const [view, setView] = useState<View>(initialView);
	const [siteId, setSiteId] = useState<string>();
	const [text, setText] = useState("");
	const q = useDeferredValue(text.trim());
	const today = todayInBogota();
	const orders = useOrders({ ...VIEWS[view].query, siteId, q: q || undefined }, { offline: true });
	const items = useMemo(() => orders.data?.pages.flatMap((p) => p.items) ?? [], [orders.data]);
	const [openId, setOpenId] = useState<string | null>(null);
	const [saved, setSaved] = useState<QuickSaved | null>(null);
	const savedRef = useRef<HTMLDivElement>(null);
	const canFill = useCanFillRounds();
	/** El informe abre desde la visita más antigua sin firmar, aunque sea de otro mes. */
	const oldest = items
		.flatMap((o) => (o.doneAt ? todayInBogota(new Date(o.doneAt)) : []))
		.sort()[0];
	const month = monthRange(today.slice(0, 7));
	const signSearch = {
		view: view === "review" ? ("review" as const) : ("unsigned" as const),
		siteId,
		from:
			(view === "sign" || view === "review") && oldest && oldest < month.from ? oldest : month.from,
		to: month.to,
	};
	const bulk =
		view === "review"
			? {
					title: "Falta la firma de quien revisa",
					text: "Ya firmaron quien entrega y quien recibe. Se revisa una vez por área y pasa a Firmadas.",
					action: "Revisar por área",
				}
			: {
					title: "Una sola firma por área",
					text: "Cada persona firma una vez y vale para el área y los equipos que están en ella.",
					action: "Firmar por área",
				};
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
					onChange={(v) => {
						setView(v);
						setOpenId(null);
					}}
					options={(Object.keys(VIEWS) as View[]).map((v) => ({
						value: v,
						label: VIEWS[v].label,
						hint: VIEWS[v].hint,
					}))}
				/>
				{saved && (
					<div ref={savedRef} tabIndex={-1} className="outline-none">
						<Message
							tone="ok"
							title={`${saved.assetCode}: ronda guardada${saved.queued ? " en este dispositivo" : ""}`}
							action={
								view !== "sign" && (
									<Button
										variant="secondary"
										onClick={() => {
											setSaved(null);
											setView("sign");
										}}
									>
										Ver las que faltan por firmar
									</Button>
								)
							}
						>
							{saved.queued && "Se enviará automáticamente al volver la señal. "}
							{saved.gaps.length > 0
								? `Para firmarla falta ${saved.gaps.join(", ")}.`
								: "Sigue con la próxima; al final firmas una vez por área."}
						</Message>
					</div>
				)}
				{(view === "sign" || view === "review") && canFill && items.length > 0 && (
					<section
						aria-label={bulk.action}
						className="surface flex flex-wrap items-center gap-4 p-4"
					>
						<div className="min-w-60 flex-1">
							<h2 className="font-semibold">{bulk.title}</h2>
							<p className="text-sm text-graphite">{bulk.text}</p>
						</div>
						<Link
							to="/ronda/informe"
							search={signSearch}
							className={cx(buttonClasses("primary"), "min-h-12 max-sm:w-full")}
						>
							{bulk.action}
						</Link>
					</section>
				)}
				<div className="controls flex flex-wrap items-end gap-3">
					<Field
						label="Buscar área"
						type="search"
						size="field"
						inputMode="search"
						placeholder="Por ejemplo, 534"
						className="wide lg:min-w-64 lg:flex-1"
						value={text}
						onChange={(e) => setText(e.target.value)}
					/>
					<SiteSelect size="field" value={siteId} onChange={setSiteId} />
				</div>
				{orders.isError ? (
					<Message tone="fail" title="No se pudieron cargar las rondas">
						{orders.error instanceof ApiProblem ? orders.error.problem.detail : "Intenta de nuevo."}
					</Message>
				) : orders.isPending ? (
					<SkeletonList label="Cargando las rondas…" />
				) : items.length === 0 ? (
					<EmptyState title={q ? `Sin resultados para «${q}»` : "Nada por aquí"}>
						{q ? "Revisa el código o búscalo en otra pestaña." : VIEWS[view].empty}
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
								<RoundRow
									key={o.id}
									order={o}
									index={i}
									today={today}
									open={openId === o.id}
									canFill={canFill && (view === "fill" || view === "sign") && o.signatures === 0}
									onToggle={() => setOpenId(openId === o.id ? null : o.id)}
									onSaved={(result) => {
										setOpenId(null);
										setSaved(result);
										window.requestAnimationFrame(() => savedRef.current?.focus());
									}}
								/>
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
