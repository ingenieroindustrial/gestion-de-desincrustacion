import {
	ArrowCounterClockwiseIcon,
	CalendarBlankIcon,
	CheckCircleIcon,
	ClockIcon,
	NotePencilIcon,
	SignatureIcon,
	SirenIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { WORK_ORDER_KIND_LABELS } from "../../../shared/schemas/scheduling.ts";
import { dueLabel, todayInBogota } from "../../../shared/work-order/overdue.ts";
import { ApiProblem } from "../../lib/api.ts";
import { warmRounds } from "../../offline/cache.ts";
import { submit } from "../../offline/outbox.ts";
import { useOutbox } from "../../offline/useOutbox.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { CountUp, DrawnCheck, SkeletonList, step } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { OutboxBar } from "../../ui/OutboxBar.tsx";
import { RoundBadge } from "../../ui/RoundBadge.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { ROUNDS_KEY, roundQuery } from "../round/api.ts";
import {
	type OrderItem,
	ORDERS_KEY,
	useCycleProgress,
	useOrders,
	useOrderSummary,
} from "../schedule/api.ts";
import { CycleSummary } from "../schedule/CycleSummary.tsx";
import { type PlaceFilter, PlaceSelects, SiteSelect, TeamTag } from "../schedule/filters.tsx";
import { CycleStatus } from "./CycleStatus.tsx";

/** Rondas que se dejan listas para abrir sin señal. */
const WARM_ROUNDS = 15;
/** Filas que se dibujan de una vez; el resto sale con «Mostrar más». */
const PAGE_ROWS = 60;
/** Lo que tarda la fila en salir después de marcarla. */
const LEAVE_MS = 700;

interface Marked {
	order: OrderItem;
	to: "done" | "pending";
	queued: boolean;
	doneOn: string | null;
}

type GroupKey = "urgent" | "overdue" | "cycle";
const GROUPS: ReadonlyArray<{ key: GroupKey; label: string }> = [
	{ key: "urgent", label: "Puntuales" },
	{ key: "overdue", label: "Vencidas" },
	{ key: "cycle", label: "Áreas del ciclo" },
];
/** En el mismo orden en que llegan del servidor (`sort=visit`). */
const groupOf = (o: OrderItem, today: string): GroupKey =>
	o.kind !== "scheduled" ? "urgent" : o.scheduledDate < today ? "overdue" : "cycle";

/** Seguimiento Biomédica (ADR 0028 y 0046): qué falta del ciclo y qué ya se realizó, cualquier día. */
export function FollowUpPage() {
	const client = useQueryClient();
	const [view, setView] = useState<"pending" | "done" | "cycle">("pending");
	const [place, setPlace] = useState<PlaceFilter>({});
	const [last, setLast] = useState<Marked | null>(null);
	const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
	const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
	const [error, setError] = useState<{ title: string; detail?: string | undefined } | null>(null);
	const [dating, setDating] = useState<OrderItem | null>(null);
	const today = todayInBogota();
	const [search, setSearch] = useState("");
	const needle = useDeferredValue(search.trim().toLowerCase());
	const [limit, setLimit] = useState(PAGE_ROWS);
	const summary = useOrderSummary(place);
	const progress = useCycleProgress(place.siteId);
	const orders = useOrders(
		view !== "done"
			? { ...place, statuses: ["scheduled"], sort: "visit", dir: "asc" }
			: {
					...place,
					statuses: ["done", "closed"],
					sort: "done",
					dir: "desc",
					q: needle || undefined,
				},
		{ offline: true },
	);
	const { entries: outbox } = useOutbox();
	const queued = useMemo(() => {
		const map = new Map<string, "done" | "pending">();
		for (const e of outbox)
			if (e.state === "pending" && (e.action === "done" || e.action === "pending"))
				map.set(e.orderId, e.action);
		return map;
	}, [outbox]);
	const loaded = useMemo(() => orders.data?.pages.flatMap((p) => p.items) ?? [], [orders.data]);
	// Lo pendiente se carga completo: se busca al instante y queda disponible sin señal.
	const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = orders;
	useEffect(() => {
		if (view === "pending" && hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
	}, [view, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);
	const items = useMemo(
		() =>
			view === "pending" && needle
				? loaded.filter((o) => `${o.assetCode} ${o.assetName}`.toLowerCase().includes(needle))
				: loaded,
		[loaded, view, needle],
	);
	const counts = summary.data?.counts;
	const offlineCopy = orders.data?.pages[0]?.offlineCopy;

	const timer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	const nextIds = items
		.slice(0, WARM_ROUNDS)
		.map((o) => o.id)
		.join();
	useEffect(() => {
		if (view === "pending" && nextIds) void warmRounds(nextIds.split(","));
	}, [view, nextIds]);

	const settle = () => {
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => {
			void client.invalidateQueries({ queryKey: ORDERS_KEY }).then(() => setLeaving(new Set()));
		}, LEAVE_MS);
	};

	const mark = async (order: OrderItem, to: "done" | "pending", doneOn: string | null = null) => {
		setError(null);
		setBusy((s) => new Set(s).add(order.id));
		try {
			const send = (action: "done" | "pending", body: object, label: string) =>
				submit({
					orderId: order.id,
					assetCode: order.assetCode,
					action,
					label,
					path: `/work-orders/${order.id}/${action}`,
					body,
				});
			// Corregir la fecha de una realizada: vuelve a pendiente y se marca con el día correcto.
			if (doneOn && last?.order.id === order.id && last.to === "done")
				await send("pending", {}, "Devolver a pendiente");
			const result =
				to === "done"
					? await send("done", doneOn ? { doneOn } : {}, "Marcar como realizada")
					: await send("pending", {}, "Devolver a pendiente");
			// La ronda y el informe toman la fecha de la marca: lo guardado en memoria ya no sirve.
			client.removeQueries({ queryKey: roundQuery(order.id).queryKey });
			void client.invalidateQueries({ queryKey: ROUNDS_KEY });
			setLast({ order, to, queued: result === "queued", doneOn });
			setLeaving((s) => new Set(s).add(order.id));
			settle();
		} catch (e) {
			setError(
				e instanceof ApiProblem
					? { title: `${order.assetCode}: ${e.problem.title}`, detail: e.problem.detail }
					: { title: `${order.assetCode}: no se pudo guardar`, detail: "Intenta de nuevo." },
			);
			void client.invalidateQueries({ queryKey: ORDERS_KEY });
		} finally {
			setBusy((s) => {
				const next = new Set(s);
				next.delete(order.id);
				return next;
			});
		}
	};

	const groups = useMemo(() => {
		const map = new Map<GroupKey, OrderItem[]>();
		for (const o of items) {
			const key = groupOf(o, today);
			map.set(key, [...(map.get(key) ?? []), o]);
		}
		let room = limit;
		return GROUPS.flatMap((g) => {
			const all = map.get(g.key) ?? [];
			const list = all.slice(0, Math.max(0, room));
			room -= list.length;
			return list.length ? [{ ...g, list, total: all.length }] : [];
		});
	}, [items, today, limit]);

	const row = (o: OrderItem, i: number) => (
		<FollowRow
			key={o.id}
			order={o}
			index={i}
			today={today}
			state={queued.get(o.id) ?? (o.status === "scheduled" ? "pending" : "done")}
			waiting={queued.has(o.id)}
			busy={busy.has(o.id)}
			leaving={leaving.has(o.id)}
			onMark={(to) => void mark(o, to)}
		/>
	);

	return (
		<>
			<PageHeader
				guide="followUp"
				title="Seguimiento Biomédica"
				eyebrow="Lo realizado y lo que falta"
			>
				<span className="leading-7">
					Marca cada área que termine <TeamTag />, en el orden que sea.
				</span>
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				<OutboxBar />
				{offlineCopy && (
					<Message tone="info" title="Estás viendo la última copia guardada">
						Se actualiza al volver la señal.
					</Message>
				)}

				{progress.data && <CycleSummary progress={progress.data} />}
				{progress.data && !progress.data.cycle && (
					<Message
						tone="info"
						title="Aún no hay un ciclo abierto"
						action={
							<Link to="/programacion" className={buttonClasses("secondary")}>
								Ir a Programación
							</Link>
						}
					>
						Al abrirlo aparecen aquí todas las áreas por realizar.
					</Message>
				)}
				<section aria-label="Resumen" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
					<Tile
						label="Vencidas"
						value={counts?.overdue ?? 0}
						Icon={WarningIcon}
						tone={counts?.overdue ? "fail" : "plain"}
						i={1}
					/>
					<Tile label="Puntuales" value={counts?.urgent ?? 0} Icon={SirenIcon} i={2} />
					<Link
						to="/ronda"
						search={{
							ver: counts?.unsigned
								? "sign"
								: counts?.unfilled || !counts?.unreviewed
									? "fill"
									: "review",
						}}
						className="lift rounded-md text-ink no-underline max-lg:col-span-2"
					>
						<Tile
							label="Rondas por firmar"
							value={counts?.unsigned ?? 0}
							Icon={SignatureIcon}
							detail={
								[
									counts?.unreviewed && `${formatInteger(counts.unreviewed)} por revisar`,
									counts?.unfilled &&
										`${formatInteger(counts.unfilled)} ${counts.unfilled === 1 ? "realizada" : "realizadas"} sin llenar`,
								]
									.filter(Boolean)
									.join(" · ") || undefined
							}
							i={3}
						/>
					</Link>
				</section>

				<div className="controls flex flex-wrap items-end gap-3">
					<Segmented
						legend="Estado"
						size="field"
						hideLegend
						value={view}
						onChange={(v) => {
							setView(v);
							setLast(null);
							setLimit(PAGE_ROWS);
						}}
						options={[
							{ value: "pending", label: "Pendientes" },
							{ value: "done", label: "Realizadas" },
							{ value: "cycle", label: "Calendario" },
						]}
					/>
					{view === "cycle" ? (
						<SiteSelect
							value={place.siteId}
							onChange={(siteId) => setPlace({ siteId })}
							size="field"
							className="wide"
						/>
					) : (
						<>
							<Field
								label="Buscar área"
								type="search"
								size="field"
								placeholder="Código o nombre"
								className="wide lg:min-w-72 lg:flex-1"
								value={search}
								onChange={(e) => {
									setSearch(e.target.value);
									setLimit(PAGE_ROWS);
								}}
							/>
							<div className="controls grid w-full grid-cols-3 gap-3 2xl:w-auto 2xl:flex-1">
								<PlaceSelects
									value={place}
									onChange={(patch) => setPlace((p) => ({ ...p, ...patch }))}
								/>
							</div>
						</>
					)}
				</div>

				{error && (
					<Message tone="fail" title={error.title}>
						{error.detail}
					</Message>
				)}
				{last && (
					<LastAction
						key={`${last.order.id}:${last.to}:${last.doneOn}`}
						marked={last}
						onUndo={() => void mark(last.order, last.to === "done" ? "pending" : "done")}
						onDate={() => setDating(last.order)}
					/>
				)}

				{view === "cycle" ? (
					<CycleStatus
						siteId={place.siteId}
						onUnit={(unit) => {
							setPlace(unit);
							setSearch("");
							setLimit(PAGE_ROWS);
							setView("pending");
						}}
					/>
				) : orders.isError ? (
					<Message tone="fail" title="No se pudieron cargar las órdenes">
						{orders.error instanceof ApiProblem ? orders.error.problem.detail : "Intenta de nuevo."}
					</Message>
				) : orders.isPending ? (
					<SkeletonList label="Cargando el seguimiento…" />
				) : items.length === 0 ? (
					<EmptyState
						title={
							needle
								? "Ninguna área coincide con la búsqueda"
								: view === "pending"
									? "No hay áreas pendientes"
									: "Aún no hay áreas realizadas"
						}
						action={
							view === "pending" &&
							!needle && (
								<Link to="/programacion" className={buttonClasses("secondary")}>
									Ver la programación
								</Link>
							)
						}
					>
						{needle
							? "Revisa el código o cambia los filtros."
							: view === "pending"
								? "Todo lo del ciclo con estos filtros está realizado."
								: "Aparecen aquí cuando se marcan como realizadas."}
					</EmptyState>
				) : view === "pending" ? (
					groups.map((g) => (
						<section key={g.key} aria-labelledby={`grupo-${g.key}`} className="flex flex-col gap-3">
							<h2
								id={`grupo-${g.key}`}
								className={cx(
									"flex items-center gap-2 text-lg font-semibold",
									g.key === "overdue" ? "text-fail-strong" : "text-pending",
								)}
							>
								{g.key === "overdue" && <WarningIcon aria-hidden="true" size={20} weight="fill" />}
								{g.label}
								<span className="tabular font-normal text-graphite">{formatInteger(g.total)}</span>
							</h2>
							<ul className="flex flex-col gap-2">{g.list.map(row)}</ul>
						</section>
					))
				) : (
					<ul className="flex flex-col gap-2">{items.map(row)}</ul>
				)}
				{view === "pending" && items.length > limit && (
					<div className="controls">
						<Button size="field" variant="secondary" onClick={() => setLimit((n) => n + PAGE_ROWS)}>
							Mostrar más
						</Button>
					</div>
				)}
				{view === "done" && orders.hasNextPage && (
					<div className="controls">
						<Button
							size="field"
							variant="secondary"
							onClick={() => void orders.fetchNextPage()}
							disabled={orders.isFetchingNextPage}
						>
							{orders.isFetchingNextPage ? "Cargando…" : "Cargar más"}
						</Button>
					</div>
				)}
			</div>
			<DoneDateDialog
				order={dating}
				today={today}
				onClose={() => setDating(null)}
				onSave={(date) => {
					if (dating) void mark(dating, "done", date);
					setDating(null);
				}}
			/>
		</>
	);
}

function Tile({
	label,
	value,
	Icon,
	tone = "plain",
	detail,
	i,
}: {
	label: string;
	value: number;
	detail?: string | undefined;
	Icon: typeof WarningIcon;
	tone?: "plain" | "fail";
	i: number;
}) {
	return (
		<div
			className={cx(
				"rise surface flex h-full flex-col justify-between gap-3 p-4",
				tone === "fail" && "border-fail/40 bg-fail-wash",
			)}
			style={step(i)}
		>
			<p
				className={cx(
					"flex items-center gap-2 text-sm font-semibold",
					tone === "fail" ? "text-fail-strong" : "text-graphite",
				)}
			>
				<Icon aria-hidden="true" size={18} />
				{label}
			</p>
			<CountUp
				value={value}
				className={cx(
					"font-mono text-3xl font-semibold",
					tone === "fail" ? "text-fail-strong" : "text-ink",
				)}
			/>
			{detail && <p className="text-xs font-semibold text-pending">{detail}</p>}
		</div>
	);
}

/** Naranja lo pendiente, rojo lo vencido y verde lo realizado; siempre con icono y texto. */
const TONES = {
	pending: {
		row: "border-l-pending-bright! bg-pending-wash!",
		text: "text-pending",
		Icon: ClockIcon,
	},
	fail: { row: "border-l-fail! bg-fail-wash!", text: "text-fail-strong", Icon: WarningIcon },
	ok: { row: "border-l-ok! bg-ok-wash!", text: "text-ok", Icon: CheckCircleIcon },
} as const;

function FollowRow({
	order: o,
	index,
	today,
	state,
	waiting,
	busy,
	leaving,
	onMark,
}: {
	order: OrderItem;
	index: number;
	today: string;
	state: "pending" | "done";
	waiting: boolean;
	busy: boolean;
	leaving: boolean;
	onMark: (to: "done" | "pending") => void;
}) {
	const locked = o.status === "closed" || o.signatures > 0;
	const shown = leaving ? (state === "done" ? "pending" : "done") : state;
	// El color sigue a la marca de inmediato: verde al realizarla, naranja o rojo al devolverla.
	const overdue = o.scheduledDate < today;
	const tone = shown === "done" ? "ok" : overdue ? "fail" : "pending";
	/** Realizada: su día. Del ciclo: la visita anterior. Puntual o vencida: su fecha límite. */
	const date =
		o.status !== "scheduled"
			? o.doneAt && todayInBogota(new Date(o.doneAt))
			: o.cycleId && !overdue
				? o.lastVisit
				: o.scheduledDate;
	const { row, text, Icon } = TONES[tone];
	return (
		<li
			className={cx(
				"rise surface grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 p-4 lg:grid-cols-[11.5rem_minmax(0,1fr)_auto_auto]",
				"border-l-6! transition-colors duration-(--duration-settle)",
				row,
				leaving && "leaving [animation-delay:380ms]",
			)}
			style={step(index)}
		>
			<div className="flex flex-col max-sm:col-span-2 max-sm:row-start-2 max-sm:flex-row max-sm:items-baseline max-sm:justify-between sm:max-lg:col-start-2 sm:max-lg:row-start-1 sm:max-lg:items-end">
				<span className={cx("inline-flex items-center gap-1.5 text-sm font-semibold", text)}>
					<Icon aria-hidden="true" size={16} weight="fill" className="shrink-0" />
					{o.status !== "scheduled"
						? "Realizada"
						: o.cycleId && !overdue
							? o.lastVisit
								? "Última visita"
								: "Sin visitas anteriores"
							: dueLabel(o.scheduledDate, today)}
				</span>
				{date && (
					<time dateTime={date} className="font-mono text-sm">
						{formatIsoDay(date)}
					</time>
				)}
				{o.kind !== "scheduled" && (
					<span className="text-sm text-graphite">{WORK_ORDER_KIND_LABELS[o.kind]}</span>
				)}
			</div>
			<div className="flex min-w-0 flex-col max-lg:col-start-1 max-lg:row-start-1 max-sm:col-span-2">
				<span className="font-mono text-lg leading-tight font-semibold">{o.assetCode}</span>
				<span className="text-sm lg:truncate">{o.assetName}</span>
				<span className="text-sm text-graphite">
					{o.unitName} · {o.floorName}
				</span>
			</div>
			<Link
				to="/ronda/$id"
				params={{ id: o.id }}
				className={cx(
					buttonClasses("quiet"),
					"min-h-12 max-lg:justify-self-start max-lg:justify-start max-lg:px-0",
				)}
				aria-label={`Ronda de ${o.assetCode}`}
			>
				<RoundBadge round={o.round} signatures={o.signatures} />
			</Link>
			{locked ? (
				<OrderStateBadge status={o.status} />
			) : (
				<div className="max-sm:col-span-2 sm:max-lg:w-72">
					{waiting && <p className="mb-1 text-xs font-semibold text-caution">Por enviar</p>}
					<fieldset disabled={busy || leaving || waiting} className="disabled:opacity-80">
						<Segmented
							legend={`Estado de ${o.assetCode}`}
							hideLegend
							size="field"
							value={shown}
							onChange={(to) => to !== state && onMark(to)}
							options={[
								{
									value: "pending",
									label: "Pendiente",
									tone: overdue ? "fail" : "pending",
								},
								{ value: "done", label: "Realizada", tone: "ok" },
							]}
						/>
					</fieldset>
				</div>
			)}
		</li>
	);
}

/** Qué se acaba de marcar, con lo que suele seguir: llenar la ronda, corregir el día o deshacer. */
function LastAction({
	marked,
	onUndo,
	onDate,
}: {
	marked: Marked;
	onUndo: () => void;
	onDate: () => void;
}) {
	const { order, to, queued, doneOn } = marked;
	return (
		<div
			role="status"
			className="rise surface sticky top-20 md:top-22 z-10 flex flex-wrap items-center gap-3 border-ok/40 bg-ok-wash p-4 shadow-(--shadow-float)"
		>
			<span className="text-ok">
				<DrawnCheck size={26} />
			</span>
			<p className="min-w-48 flex-1">
				<span className="font-semibold">
					{order.assetCode}{" "}
					{to === "done"
						? `quedó realizada ${doneOn ? `el ${formatIsoDay(doneOn)}` : "hoy"}`
						: "volvió a pendiente"}
				</span>
				<span className="block text-sm">
					{queued
						? "Se enviará al volver la señal."
						: to === "done"
							? "Ya está en el informe de rondas. Falta la luminometría."
							: "Salió del informe de rondas."}
				</span>
			</p>
			<div className="controls flex flex-wrap gap-2">
				{to === "done" && (
					<>
						<Link
							to="/ronda/$id"
							params={{ id: order.id }}
							className={cx(buttonClasses("primary"), "min-h-12")}
						>
							<NotePencilIcon aria-hidden="true" size={18} />
							Registrar ronda y luminometría
						</Link>
						<Button
							variant="secondary"
							className="min-h-12"
							icon={<CalendarBlankIcon size={18} />}
							onClick={onDate}
						>
							Fue otro día
						</Button>
					</>
				)}
				<Button
					variant="secondary"
					className="min-h-12"
					icon={<ArrowCounterClockwiseIcon size={18} />}
					onClick={onUndo}
				>
					Deshacer
				</Button>
			</div>
		</div>
	);
}

function DoneDateDialog({
	order,
	today,
	onClose,
	onSave,
}: {
	order: OrderItem | null;
	today: string;
	onClose: () => void;
	onSave: (date: string) => void;
}) {
	const [date, setDate] = useState(today);
	return (
		<Dialog
			open={order !== null}
			onClose={onClose}
			title={order ? `¿Qué día se realizó ${order.assetCode}?` : ""}
		>
			<form
				className="flex flex-col gap-4"
				onSubmit={(e) => {
					e.preventDefault();
					if (date && date <= today) onSave(date);
				}}
			>
				<Field
					label="Fecha de la visita"
					type="date"
					size="field"
					max={today}
					value={date}
					onChange={(e) => setDate(e.target.value)}
					error={date > today ? "La fecha no puede ser posterior a hoy." : undefined}
				/>
				<Button type="submit" size="field" block disabled={!date || date > today}>
					Guardar fecha
				</Button>
			</form>
		</Dialog>
	);
}
