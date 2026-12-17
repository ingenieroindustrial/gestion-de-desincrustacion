import {
	BedIcon,
	CaretRightIcon,
	HeartbeatIcon,
	MagnifyingGlassIcon,
	QrCodeIcon,
} from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { tokenFromQr } from "../../../shared/asset-qr.ts";
import { formatIsoDay, formatTime } from "../../../shared/format.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import type { OutboxEntry } from "../../offline/db.ts";
import { useOutbox } from "../../offline/useOutbox.ts";
import { Button } from "../../ui/Button.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { orderQuery, shiftQuery, type ShiftOrder } from "./api.ts";
import { SyncBar } from "./parts.tsx";
import { projected } from "./projection.ts";
import { Scanner } from "./Scanner.tsx";

const WEEKDAY = new Intl.DateTimeFormat("es-CO", { weekday: "long", timeZone: "UTC" });

function titleDate(date: string) {
	const [y, m, d] = date.split("-");
	const weekday = WEEKDAY.format(new Date(`${date}T12:00:00Z`));
	return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${d}/${m}/${y}`;
}

const TO_MEASURE = new Set<WorkOrderStatus>(["pending_atp", "rework"]);
const TO_REGISTER = new Set<WorkOrderStatus>(["scheduled", "assigned"]);

function OrderRow({ order, status }: { order: ShiftOrder; status: WorkOrderStatus }) {
	const Icon = order.asset.class === "room" ? BedIcon : HeartbeatIcon;
	const actionable = TO_MEASURE.has(status) || status === "unfit";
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
						<span className="font-mono">{order.asset.code}</span> · {order.unit} · {order.floor}
					</span>
					<span className="flex flex-wrap items-center gap-2">
						<OrderStateBadge status={status} />
						{order.overdue ? (
							<span className="text-xs font-semibold text-fail">
								Vencida · programada el {formatIsoDay(order.scheduledDate)}
							</span>
						) : (
							<span className="font-mono text-xs text-graphite">
								{formatTime(order.windowStart)}–{formatTime(order.windowEnd)}
							</span>
						)}
					</span>
				</span>
				<CaretRightIcon aria-hidden size={22} className="shrink-0 text-graphite" />
			</Link>
		</li>
	);
}

/** Abre la OD de un activo: primero con la copia del turno (sirve sin señal), luego con el servidor. */
function useOpenAsset(orders: ShiftOrder[]) {
	const navigate = useNavigate();
	const [message, setMessage] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const open = useCallback(
		async (query: { qr?: string; code?: string }) => {
			setMessage(null);
			const token = query.qr ? tokenFromQr(query.qr) : null;
			if (query.qr && !token) {
				setMessage("Ese código QR no es una etiqueta de activo de la clínica.");
				return;
			}
			const code = query.code?.trim().toUpperCase();
			const local = orders.find((o) =>
				token ? o.asset.qrToken.toLowerCase() === token : o.asset.code === code,
			);
			const go = (id: string, scanned: boolean) =>
				navigate({
					to: "/campo/orden/$id",
					params: { id },
					search: scanned && token ? { qr: token } : {},
				});
			if (local) {
				await go(local.id, Boolean(token));
				return;
			}
			setBusy(true);
			try {
				const params = token
					? `qr=${encodeURIComponent(token)}`
					: `code=${encodeURIComponent(code ?? "")}`;
				const found = await api<{ orderId: string; via: string | null }>(`/field/lookup?${params}`);
				// En la habitación se confirma con el código: el QR leído era el de un equipo (ADR 0018).
				await go(found.orderId, found.via === null);
			} catch (e) {
				setMessage(
					e instanceof ApiProblem
						? (e.problem.detail ?? e.problem.title)
						: "No se pudo buscar el activo. Intente de nuevo.",
				);
			} finally {
				setBusy(false);
			}
		},
		[orders, navigate],
	);
	return { open, message, busy, clear: () => setMessage(null) };
}

/** Mi turno de Biomédica: OD del día en su alcance, primero lo que espera medición (ADR 0022). */
export function ShiftPage() {
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch, isFetching } = useQuery(shiftQuery);
	const outbox = useOutbox();
	const [scanning, setScanning] = useState(false);
	const [code, setCode] = useState("");
	const orders = data?.orders ?? [];
	const finder = useOpenAsset(orders);

	// Descarga el detalle de las OD del turno para trabajar sin señal (§4.3).
	useEffect(() => {
		if (!data || data.offlineCopy || !navigator.onLine) return;
		for (const order of data.orders.slice(0, 60))
			void queryClient.prefetchQuery({ ...orderQuery(order.id), staleTime: 5 * 60_000 });
	}, [data, queryClient]);

	const byOrder = useMemo(() => {
		const map = new Map<string, OutboxEntry[]>();
		for (const e of outbox.entries) map.set(e.orderId, [...(map.get(e.orderId) ?? []), e]);
		return map;
	}, [outbox.entries]);
	const rows = orders.map((order) => ({
		order,
		status: projected(order, byOrder.get(order.id) ?? []).status,
	}));
	const counts = {
		register: rows.filter((r) => TO_REGISTER.has(r.status)).length,
		measure: rows.filter((r) => TO_MEASURE.has(r.status)).length,
		unfit: rows.filter((r) => r.status === "unfit").length,
		handover: rows.filter((r) => r.status === "pending_handover").length,
	};
	const onScan = useCallback(
		(text: string) => {
			setScanning(false);
			void finder.open({ qr: text });
		},
		[finder],
	);
	const submitCode = (event: FormEvent) => {
		event.preventDefault();
		if (code.trim()) void finder.open({ code });
	};

	return (
		<div className="flex flex-col">
			<header className="flex flex-col gap-3 border-b border-rule px-4 pt-4 pb-4">
				<SyncBar state={outbox} />
				<div>
					<h1 className="text-2xl font-semibold">Mi turno</h1>
					{data && (
						<p className="text-sm text-graphite">
							{titleDate(data.date)}
							{data.offlineCopy && ` · copia guardada a las ${formatTime(data.offlineCopy)}`}
						</p>
					)}
				</div>
				<Button size="field" block onClick={() => setScanning(true)}>
					<QrCodeIcon aria-hidden size={24} />
					Escanear QR
				</Button>
				<form onSubmit={submitCode} className="flex gap-2" role="search">
					<label htmlFor="buscar-codigo" className="sr-only">
						Código del activo
					</label>
					<input
						id="buscar-codigo"
						value={code}
						onChange={(e) => {
							setCode(e.target.value);
							finder.clear();
						}}
						placeholder="Código, p. ej. HAB-401"
						autoCapitalize="characters"
						autoComplete="off"
						className="min-h-14 min-w-0 flex-1 rounded-sm border border-control bg-paper-raised px-3 font-mono text-lg uppercase placeholder:font-sans placeholder:text-base placeholder:normal-case focus:outline-none focus-visible:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)]"
					/>
					<Button type="submit" variant="secondary" size="field" disabled={finder.busy}>
						<MagnifyingGlassIcon aria-hidden size={22} />
						Buscar
					</Button>
				</form>
				{finder.message && (
					<Message tone="caution" title="No se abrió la orden">
						{finder.message}
					</Message>
				)}
				{rows.length > 0 && (
					<dl className="mt-1 grid grid-cols-2 gap-y-3 border-t border-ink pt-3 min-[420px]:grid-cols-4">
						{[
							["Por registrar", counts.register],
							["Por medir", counts.measure],
							["No aptas", counts.unfit],
							["Por entregar", counts.handover],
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
			{data && rows.length === 0 && (
				<div className="p-4">
					<EmptyState title="No hay órdenes pendientes hoy">
						No hay desincrustaciones programadas para hoy en su sede. Si cree que es un error,
						comuníquese con Coordinación.
					</EmptyState>
				</div>
			)}
			{rows.length > 0 && (
				<ul aria-label="Órdenes del turno">
					{rows.map(({ order, status }) => (
						<OrderRow key={order.id} order={order} status={status} />
					))}
				</ul>
			)}
			<Scanner open={scanning} onClose={() => setScanning(false)} onResult={onScan} />
		</div>
	);
}
