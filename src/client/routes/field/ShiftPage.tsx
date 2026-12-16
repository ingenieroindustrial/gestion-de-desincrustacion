import {
	BedIcon,
	CaretRightIcon,
	CloudCheckIcon,
	CloudSlashIcon,
	HeartbeatIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { formatTime } from "../../../shared/format.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { shiftQuery, type ShiftOrder } from "./api.ts";

/** Estado de conexión siempre visible en campo (§4.3). La cola sin conexión llega en la Fase 2. */
function SyncStatus() {
	const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
	useEffect(() => {
		const update = () => setOnline(navigator.onLine);
		window.addEventListener("online", update);
		window.addEventListener("offline", update);
		return () => {
			window.removeEventListener("online", update);
			window.removeEventListener("offline", update);
		};
	}, []);
	return (
		<p
			role="status"
			className={`flex items-center gap-1.5 text-xs font-semibold ${online ? "text-ok" : "text-fail"}`}
		>
			{online ? <CloudCheckIcon aria-hidden size={18} /> : <CloudSlashIcon aria-hidden size={18} />}
			{online ? "En línea · todo sincronizado" : "Sin conexión"}
		</p>
	);
}

const WEEKDAY = new Intl.DateTimeFormat("es-CO", { weekday: "long", timeZone: "UTC" });

function titleDate(date: string) {
	const [y, m, d] = date.split("-");
	const weekday = WEEKDAY.format(new Date(`${date}T12:00:00Z`));
	return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${d}/${m}/${y}`;
}

function OrderRow({ order }: { order: ShiftOrder }) {
	const Icon = order.asset.class === "room" ? BedIcon : HeartbeatIcon;
	const actionable =
		order.status === "pending_atp" || order.status === "rework" || order.status === "in_progress";
	return (
		<li>
			<Link
				to="/campo/orden/$id"
				params={{ id: order.id }}
				className={`flex min-h-20 items-center gap-3 border-b border-rule px-4 py-3 text-ink no-underline active:bg-paper-sunk ${actionable ? "bg-paper-raised" : ""}`}
			>
				<Icon aria-hidden size={28} className="shrink-0 text-graphite" />
				<span className="flex min-w-0 flex-1 flex-col gap-1">
					<span className="truncate text-lg leading-6 font-semibold">{order.asset.name}</span>
					<span className="truncate text-sm text-graphite">
						{order.unit} · {order.floor}
					</span>
					<span className="flex flex-wrap items-center gap-2">
						<OrderStateBadge status={order.status} />
						<span className="font-mono text-xs text-graphite">
							{formatTime(order.windowStart)}–{formatTime(order.windowEnd)}
						</span>
					</span>
				</span>
				<CaretRightIcon aria-hidden size={22} className="shrink-0 text-graphite" />
			</Link>
		</li>
	);
}

/** Mi turno: OD asignadas hoy, primero las que esperan una acción (§4.3). */
export function ShiftPage() {
	const { data, error, isPending, refetch, isFetching } = useQuery(shiftQuery);
	const toMeasure = data?.orders.filter((o) => o.status === "pending_atp").length ?? 0;
	const cleaning =
		data?.orders.filter((o) => o.status === "in_progress" || o.status === "rework").length ?? 0;
	const toStart = data?.orders.filter((o) => o.status === "assigned").length ?? 0;

	return (
		<div className="flex flex-col">
			<header className="flex flex-col gap-2 border-b border-rule px-4 pt-5 pb-4">
				<SyncStatus />
				<h1 className="text-2xl font-semibold">Mi turno</h1>
				{data && <p className="text-sm text-graphite">{titleDate(data.date)}</p>}
				{data && data.orders.length > 0 && (
					<dl className="mt-2 grid grid-cols-3 border-t border-ink pt-3">
						{[
							["Por medir", toMeasure],
							["En limpieza", cleaning],
							["Por iniciar", toStart],
						].map(([label, value]) => (
							<div key={label} className="flex flex-col">
								<dt className="eyebrow">{label}</dt>
								<dd className="font-mono text-2xl font-semibold tabular">{value}</dd>
							</div>
						))}
					</dl>
				)}
			</header>
			{isPending && <p className="px-4 py-6 text-graphite">Cargando su turno…</p>}
			{error && (
				<div className="p-4">
					<Message
						tone="fail"
						title="No se pudo cargar su turno"
						action={
							<Button
								variant="secondary"
								size="field"
								onClick={() => refetch()}
								disabled={isFetching}
							>
								Reintentar
							</Button>
						}
					>
						{error instanceof ApiProblem ? error.problem.detail : "Intente de nuevo."}
					</Message>
				</div>
			)}
			{data && data.orders.length === 0 && (
				<div className="p-4">
					<EmptyState title="No tiene órdenes para hoy">
						Coordinación aún no le ha asignado órdenes. Si cree que es un error, comuníquese con su
						coordinadora.
					</EmptyState>
				</div>
			)}
			{data && data.orders.length > 0 && (
				<ul aria-label="Órdenes del turno">
					{data.orders.map((order) => (
						<OrderRow key={order.id} order={order} />
					))}
				</ul>
			)}
		</div>
	);
}
