import {
	ArrowCounterClockwiseIcon,
	BedIcon,
	CaretLeftIcon,
	CaretRightIcon,
	CheckIcon,
	DownloadSimpleIcon,
	HeartbeatIcon,
	MagicWandIcon,
	PlusIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { formatInteger, formatIsoDay, formatMonth } from "../../../shared/format.ts";
import { uuidv7 } from "../../../shared/ids.ts";
import {
	defaultMonth,
	type MonthlyItem,
	proposeMonth,
	stepMonth,
	workingDays,
} from "../../../shared/scheduling/monthly.ts";
import { DAY_MAX_MINUTES, dayOverflow, hours } from "../../../shared/scheduling/day-limit.ts";
import { groupKey } from "../../../shared/scheduling/rules.ts";
import { todayInBogota } from "../../../shared/work-order/overdue.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { CountUp, ProgressRing, SkeletonList } from "../../ui/motion.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Select } from "../../ui/Select.tsx";
import { type Site, useCatalogList } from "../catalog/api.ts";
import { PageHeader } from "../common/PageHeader.tsx";
import { type MonthContext, ORDERS_KEY, useMonth } from "./api.ts";
import { TeamTag } from "./filters.tsx";
import { MonthCalendar } from "./MonthCalendar.tsx";
import { MonthList } from "./MonthList.tsx";
import {
	buildEntries,
	classCount,
	type Entry,
	loadByDay,
	movableEntries,
	pendingToSchedule,
	ruleSummary,
	toMonthlyAsset,
} from "./month-model.ts";
import { NewOrderDialog } from "./OrderDialogs.tsx";

const CLASS_NAMES = {
	all: { one: "visita", many: "visitas", title: "Ambos" },
	room: { one: "habitación", many: "habitaciones", title: "Habitaciones" },
	equipment: { one: "equipo", many: "equipos", title: "Equipos" },
} as const;

/**
 * La propuesta sin confirmar se conserva mientras la pestaña siga abierta. El número cambia
 * cuando una propuesta anterior ya no sirve: las de antes de nivelar podían pasar de 10 horas.
 */
const storageKey = (siteId: string, month: string) => `propuesta:2:${siteId}:${month}`;
function readProposal(siteId: string, month: string): MonthlyItem[] | null {
	try {
		const raw = sessionStorage.getItem(storageKey(siteId, month));
		return raw ? (JSON.parse(raw) as MonthlyItem[]) : null;
	} catch {
		return null;
	}
}

/** Programación mensual (ADR 0027): generar, ajustar y confirmar. */
export function MonthPage() {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const [chosenSite, setChosenSite] = useState("");
	const siteId = chosenSite || (sites.data?.[0]?.id ?? "");
	const [month, setMonth] = useState(() => defaultMonth(todayInBogota()));
	const [creating, setCreating] = useState(false);
	const context = useMonth(siteId, month);

	return (
		<>
			<PageHeader
				guide="schedule"
				title="Programación"
				eyebrow="Plan mensual de desincrustación"
				actions={
					<>
						<Link
							to="/programacion/inventario"
							search={{ ver: "habitaciones" }}
							className={buttonClasses("secondary")}
						>
							<BedIcon aria-hidden="true" size={18} />
							Inventario de habitaciones
						</Link>
						<Link
							to="/programacion/inventario"
							search={{ ver: "equipos" }}
							className={buttonClasses("secondary")}
						>
							<HeartbeatIcon aria-hidden="true" size={18} />
							Inventario de equipos
						</Link>
						<Link to="/programacion/exportar" className={buttonClasses("quiet")}>
							<DownloadSimpleIcon aria-hidden="true" size={18} />
							Exportar
						</Link>
						<Link to="/programacion/importar" className={buttonClasses("quiet")}>
							Importar
						</Link>
						<Link to="/programacion/lotes" className={buttonClasses("quiet")}>
							Historial
						</Link>
						<Button
							variant="secondary"
							icon={<PlusIcon size={18} />}
							onClick={() => setCreating(true)}
						>
							Nueva orden
						</Button>
					</>
				}
			>
				<span className="leading-7">
					Sale del inventario de habitaciones y del de equipos. Asignado a <TeamTag />
				</span>
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				<div className="controls flex flex-wrap items-end justify-between gap-4">
					<MonthStepper month={month} onChange={setMonth} />
					{siteId && (
						<Select
							label="Sede"
							options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
							value={siteId}
							onChange={(e) => setChosenSite(e.target.value)}
						/>
					)}
				</div>
				{context.isError ? (
					<Message tone="fail" title="No se pudo cargar el mes">
						{context.error instanceof ApiProblem
							? context.error.problem.detail
							: "Intenta de nuevo."}
					</Message>
				) : !context.data ? (
					sites.isSuccess && !siteId ? (
						<EmptyState title="Aún no hay sedes">
							Crea la sede y sus habitaciones en el catálogo para poder programar.
						</EmptyState>
					) : (
						<SkeletonList label="Cargando el mes…" rows={6} />
					)
				) : (
					<MonthBoard key={`${siteId}:${month}`} siteId={siteId} context={context.data} />
				)}
			</div>
			<NewOrderDialog open={creating} onClose={() => setCreating(false)} />
		</>
	);
}

function MonthStepper({ month, onChange }: { month: string; onChange: (m: string) => void }) {
	const arrow =
		"inline-flex size-12 shrink-0 items-center justify-center rounded-md border border-control bg-paper-raised text-ink shadow-(--shadow-control) transition-transform hover:bg-paper-sunk active:translate-y-px";
	return (
		<div className="wide flex items-center justify-between gap-3">
			<button
				type="button"
				className={arrow}
				aria-label="Mes anterior"
				onClick={() => onChange(stepMonth(month, -1))}
			>
				<CaretLeftIcon aria-hidden="true" size={20} />
			</button>
			<h2
				aria-live="polite"
				className="min-w-0 flex-1 text-center text-xl lg:min-w-56 font-semibold"
			>
				<span key={month} className="rise inline-block first-letter:uppercase">
					{formatMonth(month)}
				</span>
			</h2>
			<button
				type="button"
				className={arrow}
				aria-label="Mes siguiente"
				onClick={() => onChange(stepMonth(month, 1))}
			>
				<CaretRightIcon aria-hidden="true" size={20} />
			</button>
		</div>
	);
}

function MonthBoard({ siteId, context }: { siteId: string; context: MonthContext }) {
	const { month, today } = context;
	const isAdmin = rolesOf(useSession()).includes("admin");
	const [assetClass, setAssetClass] = useState<keyof typeof CLASS_NAMES>("all");
	const [layout, setLayout] = useState<"list" | "calendar">("list");
	const [unitId, setUnitId] = useState("");
	const [search, setSearch] = useState("");
	const [openId, setOpenId] = useState<string | null>(null);
	const [confirmed, setConfirmed] = useState<{ orders: number; carriedOver: number } | null>(null);
	const [items, setItems] = useState<MonthlyItem[] | null>(() => readProposal(siteId, month));
	/** Lo que la última propuesta dejó por fuera porque ningún día tenía espacio. */
	const [unfit, setUnfit] = useState<string[]>([]);
	const [moveError, setMoveError] = useState<string | null>(null);
	const [submitKey, setSubmitKey] = useState(uuidv7);

	useEffect(() => {
		const key = storageKey(siteId, month);
		if (items) sessionStorage.setItem(key, JSON.stringify(items));
		else sessionStorage.removeItem(key);
	}, [items, siteId, month]);

	const holidays = useMemo(
		() => new Map(context.holidays.map((h) => [h.date, h.name])),
		[context.holidays],
	);
	const days = useMemo(
		() => workingDays(month, today, new Set(holidays.keys())),
		[month, today, holidays],
	);
	const entries = useMemo(() => buildEntries(context, items), [context, items]);
	const inClass = (choice: keyof typeof CLASS_NAMES) =>
		entries.filter((e) => choice === "all" || e.asset.class === choice);
	const ofClass = inClass(assetClass);
	/** Lo que sí se visita este mes: base del avance. */
	const expected = ofClass.filter((e) => e.state !== "skipped");
	const names = CLASS_NAMES[assetClass];
	const units = [...new Map(ofClass.map((e) => [e.asset.unitId, e.asset.unitName]))].sort((a, b) =>
		a[1].localeCompare(b[1], "es"),
	);
	const needle = search.trim().toLowerCase();
	const shown = ofClass.filter(
		(e) =>
			(!unitId || e.asset.unitId === unitId) &&
			(!needle || `${e.asset.code} ${e.asset.name}`.toLowerCase().includes(needle)),
	);
	/** Solo se programa lo que muestran los filtros (ADR 0042); lo demás se avisa. */
	const missing = shown.filter((e) => e.state === "none");
	const pending = pendingToSchedule(entries);
	const noRoom = entries.filter((e) => e.state === "none" && unfit.includes(e.asset.id));
	const filtered = shown.length < entries.length;
	const open = entries.find((e) => e.asset.id === openId) ?? null;
	const past = month < today.slice(0, 7);
	const load = useMemo(() => loadByDay(context.orders, entries), [context.orders, entries]);
	const overloaded = Object.keys(load)
		.filter((d) => (load[d] ?? 0) > DAY_MAX_MINUTES)
		.sort();
	/** Por qué no cabe la visita ese día; vacío si cabe o si no cambia de fecha. */
	const overflowOf = (entry: Entry, date: string) =>
		entry.date === date ? undefined : dayOverflow(load[date] ?? 0, entry.asset.minutes);

	/** Suma a la propuesta con fecha automática: todo lo que falta o una sola habitación o equipo. */
	const propose = (targets: readonly Entry[]) => {
		const groupDays: Record<string, string> = {};
		for (const e of entries) {
			if (!e.date) continue;
			const group = groupKey(e.asset.groupName);
			if (group && e.state !== "done") groupDays[group] ??= e.date;
		}
		setConfirmed(null);
		setMoveError(null);
		const placed = proposeMonth({
			assets: targets.map((e) => toMonthlyAsset(e.asset)),
			days,
			load,
			groupDays,
			// Al agregar una sola visita, las demás se quedan donde están.
			movable: targets.length > 1 ? movableEntries(entries, items ?? []) : [],
		});
		const ids = new Set(placed.map((i) => i.assetId));
		setUnfit(targets.filter((e) => !ids.has(e.asset.id)).map((e) => e.asset.id));
		if (placed.length > 0)
			setItems([...(items ?? []).filter((i) => !ids.has(i.assetId)), ...placed]);
		setSubmitKey(uuidv7());
	};

	const confirm = useMutation({
		mutationFn: () =>
			api<{ batchId: string; orders: number; carriedOver: number }>("/monthly/confirm", {
				method: "POST",
				body: { siteId, month, items },
				headers: { "idempotency-key": submitKey },
			}),
		onSuccess: async (r) => {
			await queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
			setItems(null);
			setConfirmed(r);
		},
	});
	const move = useMutation({
		mutationFn: ({ orderId, date }: { orderId: string; date: string }) =>
			api(`/work-orders/${orderId}`, { method: "PATCH", body: { scheduledDate: date } }),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ORDERS_KEY }),
	});

	/** Cambia la fecha: en la propuesta es inmediato; en una orden ya programada se guarda. */
	const moveTo = (entry: Entry, date: string) => {
		if (entry.date === date) return;
		const overflow = overflowOf(entry, date);
		setMoveError(overflow ? `${entry.asset.code} · ${formatIsoDay(date)}. ${overflow}` : null);
		if (overflow) return;
		if (entry.order) move.mutate({ orderId: entry.order.id, date });
		else
			setItems((current) => [
				...(current ?? []).filter((i) => i.assetId !== entry.asset.id),
				{ assetId: entry.asset.id, date, byHand: true },
			]);
	};
	/** Sale de la propuesta al instante. Lo que ya es una orden se quita en el diálogo, con motivo. */
	const remove = (entry: Entry) => {
		const rest = (items ?? []).filter((i) => i.assetId !== entry.asset.id);
		setItems(rest.length > 0 ? rest : null);
	};

	const scheduled = ofClass.filter((e) => e.order).length;
	const done = ofClass.filter((e) => e.state === "done").length;
	const proposed = ofClass.filter((e) => e.state === "proposed").length;
	const overdue = missing.filter((e) => e.asset.overdueSince).length;

	return (
		<>
			<Segmented
				legend="Ver"
				hideLegend
				size="field"
				value={assetClass}
				onChange={(v) => {
					setAssetClass(v);
					setUnitId("");
				}}
				options={(["all", "room", "equipment"] as const).map((c) => ({
					value: c,
					label: CLASS_NAMES[c].title,
					count: formatInteger(inClass(c).length),
				}))}
			/>

			<section
				aria-label={`Resumen de ${names.many}`}
				className="surface flex flex-wrap items-center gap-x-6 gap-y-5 p-5 sm:gap-x-10"
			>
				<ProgressRing
					value={expected.length ? done / expected.length : 0}
					size={104}
					label={`${done} de ${expected.length} ${names.many} realizadas este mes`}
				>
					<span className="flex flex-col">
						<CountUp value={done} className="font-mono text-xl font-semibold" />
						<span className="text-2xs text-graphite">de {expected.length}</span>
					</span>
				</ProgressRing>
				<dl className="flex min-w-0 gap-x-10 gap-y-2 max-sm:flex-1 max-sm:flex-col sm:flex-wrap">
					{[
						["Programadas", scheduled],
						["Realizadas", done],
						[
							items ? "En la propuesta" : "Sin programar",
							items ? proposed : expected.length - scheduled,
						],
						...(ofClass.length > expected.length
							? [["No entran este mes", ofClass.length - expected.length]]
							: []),
					].map(([label, value]) => (
						<div
							key={label}
							className="flex items-baseline justify-between gap-3 sm:flex-col-reverse sm:gap-0 sm:items-start"
						>
							<dt className="text-xs text-graphite">{label}</dt>
							<dd>
								<CountUp value={value as number} className="font-mono text-2xl font-semibold" />
							</dd>
						</div>
					))}
				</dl>
				{missing.length > 0 && !past && (
					<div className="flex min-w-64 flex-1 flex-col gap-2 max-lg:basis-full lg:items-end">
						<Button
							size="field"
							icon={<MagicWandIcon size={22} />}
							onClick={() => propose(missing)}
							disabled={days.length === 0}
						>
							{items ? "Programar lo que falta" : "Generar programación"}
						</Button>
						<p className="text-sm text-graphite lg:text-right">
							{days.length === 0
								? "Ya no quedan días hábiles en este mes. Pasa al siguiente."
								: `${filtered ? "Solo lo filtrado: reparte" : "Reparte"} ${classCount(missing)} en ${days.length} días hábiles${overdue > 0 ? `; ${formatInteger(overdue)} vencidas van primero` : ""}.`}
						</p>
					</div>
				)}
			</section>

			{confirmed && (
				<Message
					tone="ok"
					title={
						confirmed.orders === 1
							? "Quedó programada 1 orden"
							: `Quedaron programadas ${formatInteger(confirmed.orders)} órdenes`
					}
					action={
						<Link to={isAdmin ? "/ordenes" : "/seguimiento"} className={buttonClasses("secondary")}>
							{isAdmin ? "Ver las órdenes" : "Ver en Seguimiento"}
						</Link>
					}
				>
					{confirmed.carriedOver > 0 &&
						`${formatInteger(confirmed.carriedOver)} vencidas de meses anteriores pasaron a este mes.`}
				</Message>
			)}
			{noRoom.length > 0 && (
				<Message
					tone="caution"
					title={`No ${noRoom.length === 1 ? "cabe" : "caben"} ${classCount(noRoom)} en ${formatMonth(month)}`}
				>
					Cada día admite máximo {hours(DAY_MAX_MINUTES)} de actividades y no queda espacio para:{" "}
					{noRoom.map((e) => e.asset.code).join(", ")}.
				</Message>
			)}
			{overloaded.length > 0 && !past && (
				<Message
					tone="caution"
					title={`${overloaded.length === 1 ? "Un día pasa" : `${overloaded.length} días pasan`} de ${hours(DAY_MAX_MINUTES)} de actividades`}
				>
					{overloaded.map((d) => `${formatIsoDay(d)}: ${hours(load[d] ?? 0)}`).join(" · ")}. Pasa
					visitas a otro día.
				</Message>
			)}
			{moveError && (
				<Message tone="fail" title="No se cambió la fecha">
					{moveError}
				</Message>
			)}
			{pending.length > 0 && !past && (
				<Message
					tone="caution"
					title={`${pending.length === 1 ? "Falta" : "Faltan"} ${classCount(pending)} por programar en ${formatMonth(month)}`}
					action={
						<Button
							variant="secondary"
							onClick={() => {
								const classes = new Set(pending.map((e) => e.asset.class));
								setAssetClass(classes.size === 1 ? (pending[0] as Entry).asset.class : "all");
								setUnitId("");
								setSearch("");
							}}
						>
							Ver lo que falta
						</Button>
					}
				>
					La programación solo incluye lo que tenías filtrado o agregaste.
				</Message>
			)}
			{move.error && (
				<Message tone="fail" title="No se pudo cambiar la fecha">
					{move.error instanceof ApiProblem
						? (move.error.problem.detail ??
							Object.values(move.error.problem.errors ?? {})
								.flat()
								.join(" "))
						: "Intenta de nuevo."}
				</Message>
			)}

			<div className="controls flex flex-wrap items-end gap-3">
				<div className="max-md:hidden">
					<Segmented
						legend="Presentación"
						value={layout}
						onChange={setLayout}
						options={[
							{ value: "list", label: "Lista" },
							{ value: "calendar", label: "Calendario" },
						]}
					/>
				</div>
				<Select
					label="Servicio"
					placeholder="Todos"
					className="lg:min-w-52"
					options={units.map(([value, label]) => ({ value, label }))}
					value={unitId}
					onChange={(e) => setUnitId(e.target.value)}
				/>
				<Field
					label="Buscar"
					type="search"
					placeholder="Código o nombre"
					className="lg:min-w-44"
					value={search}
					onChange={(e) => setSearch(e.target.value)}
				/>
			</div>

			{shown.length === 0 ? (
				<EmptyState title={`No hay ${names.many} con esos filtros`}>
					Cambia el servicio o la búsqueda.
				</EmptyState>
			) : (
				<>
					<div className={layout === "calendar" ? "md:hidden" : undefined}>
						<MonthList
							entries={shown}
							today={today}
							names={names}
							onOpen={(e) => setOpenId(e.asset.id)}
							onAdd={past || days.length === 0 ? null : (e) => propose([e])}
							onRemove={(e) => (e.order ? setOpenId(e.asset.id) : remove(e))}
						/>
					</div>
					{layout === "calendar" && (
						<div className="max-md:hidden">
							<MonthCalendar
								entries={shown.filter((e) => e.state !== "skipped")}
								month={month}
								today={today}
								holidays={holidays}
								names={names}
								onMove={moveTo}
								onOpen={(e) => setOpenId(e.asset.id)}
							/>
						</div>
					)}
				</>
			)}

			{items && (
				<div className="rise glass sticky bottom-24 z-10 flex flex-wrap items-center justify-between gap-3 border-brand/40 p-4 lg:bottom-4">
					<div className="flex min-w-0 flex-col gap-0.5">
						<p role="status" className="font-semibold">
							Propuesta de {classCount(entries.filter((e) => e.state === "proposed"))}, aún sin
							guardar
						</p>
						<p className="text-sm text-graphite">
							{confirm.error instanceof ApiProblem ? (
								<span role="alert" className="font-semibold text-fail-strong">
									{confirm.error.problem.detail ?? confirm.error.problem.title}
								</span>
							) : (
								"Agrega, quita o cambia fechas y confirma."
							)}
						</p>
					</div>
					<div className="controls flex flex-wrap gap-2">
						<Button
							variant="secondary"
							icon={<ArrowCounterClockwiseIcon size={18} />}
							onClick={() => {
								confirm.reset();
								setItems(null);
							}}
							disabled={confirm.isPending}
						>
							Descartar
						</Button>
						<Button
							icon={<CheckIcon size={18} />}
							onClick={() => confirm.mutate()}
							disabled={confirm.isPending || items.length === 0}
						>
							{confirm.isPending ? "Guardando…" : "Confirmar programación"}
						</Button>
					</div>
				</div>
			)}

			<EntryDialog
				entry={open}
				month={month}
				today={today}
				holidays={holidays}
				overflowOf={overflowOf}
				onClose={() => setOpenId(null)}
				onMove={moveTo}
				onRemove={remove}
			/>
		</>
	);
}

/** Cambiar la fecha sin arrastrar: teclado, lector de pantalla y teléfono. */
function EntryDialog({
	entry,
	month,
	today,
	holidays,
	overflowOf,
	onClose,
	onMove,
	onRemove,
}: {
	entry: Entry | null;
	month: string;
	today: string;
	holidays: ReadonlyMap<string, string>;
	overflowOf: (entry: Entry, date: string) => string | undefined;
	onClose: () => void;
	onMove: (entry: Entry, date: string) => void;
	onRemove: (entry: Entry) => void;
}) {
	const [date, setDate] = useState("");
	const id = entry?.asset.id;
	const current = entry?.date ?? "";
	useEffect(() => setDate(current), [id, current]);
	const [reason, setReason] = useState("");
	const cancel = useMutation({
		mutationFn: (orderId: string) =>
			api(`/work-orders/${orderId}/cancel`, { method: "POST", body: { reason } }),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
			onClose();
		},
	});
	const { reset } = cancel;
	useEffect(() => {
		setReason("");
		reset();
	}, [id, reset]);
	if (!entry)
		return (
			<Dialog open={false} onClose={onClose} title="">
				{null}
			</Dialog>
		);
	const { asset } = entry;
	const editable = entry.state !== "done";
	const error =
		date && !date.startsWith(month)
			? `Elige un día de ${formatMonth(month)}.`
			: date && date < today && date !== current
				? "Ese día ya pasó."
				: date
					? overflowOf(entry, date)
					: undefined;
	const holiday = holidays.get(date);
	const cancelProblem = cancel.error instanceof ApiProblem ? cancel.error : null;
	return (
		<Dialog
			open
			onClose={onClose}
			title={asset.code}
			description={`${asset.name} · ${asset.unitName} · ${asset.floorName}`}
		>
			<div className="flex flex-col gap-5">
				<dl className="grid grid-cols-2 gap-4 text-sm">
					<div>
						<dt className="text-graphite">Última visita</dt>
						<dd className="tabular">
							{asset.lastVisit ? formatIsoDay(asset.lastVisit) : "Sin registro"}
						</dd>
					</div>
					<div>
						<dt className="text-graphite">Tiempo estimado</dt>
						<dd className="tabular">{asset.minutes} min</dd>
					</div>
					{asset.overdueSince && (
						<div className="col-span-2">
							<dt className="text-graphite">Vencida desde</dt>
							<dd className="tabular font-semibold text-fail-strong">
								{formatIsoDay(asset.overdueSince)}
							</dd>
						</div>
					)}
				</dl>
				<p className="text-sm">
					<span className="font-semibold">Programación automática:</span> {ruleSummary(asset)}.{" "}
					<Link
						to="/programacion/inventario"
						search={{
							ver: asset.class === "room" ? "habitaciones" : "equipos",
							buscar: asset.code,
						}}
					>
						Cambiar parámetros
					</Link>
				</p>
				{editable ? (
					<form
						className="flex flex-col gap-4"
						onSubmit={(e) => {
							e.preventDefault();
							if (!date || error) return;
							onMove(entry, date);
							onClose();
						}}
					>
						<Field
							label="Fecha programada"
							type="date"
							size="field"
							min={month === today.slice(0, 7) ? today : `${month}-01`}
							value={date}
							onChange={(e) => setDate(e.target.value)}
							error={error}
							hint={holiday ? `Es festivo: ${holiday}.` : undefined}
						/>
						<div className="controls flex flex-wrap gap-2">
							<Button type="submit" size="field" disabled={!date || Boolean(error)}>
								{entry.date ? "Cambiar fecha" : "Programar"}
							</Button>
							{entry.state === "proposed" && (
								<Button
									size="field"
									variant="quiet"
									onClick={() => {
										onRemove(entry);
										onClose();
									}}
								>
									Quitar de la propuesta
								</Button>
							)}
						</div>
						{(entry.state === "none" || entry.state === "skipped") && (
							<p className="text-sm text-graphite">
								Se agrega a una propuesta; confírmala para guardarla.
							</p>
						)}
					</form>
				) : (
					<Message tone="ok" title="Ya se realizó">
						La fecha de una orden realizada no se puede mover.
					</Message>
				)}
				{editable && entry.order && (
					<form
						className="flex flex-col gap-4 border-t border-rule pt-5"
						aria-labelledby="quitar-del-mes"
						onSubmit={(e) => {
							e.preventDefault();
							if (entry.order) cancel.mutate(entry.order.id);
						}}
					>
						<h3 id="quitar-del-mes" className="font-semibold">
							Quitar del mes
						</h3>
						<Field
							label="Motivo"
							size="field"
							hint="Cancela la orden y queda en la bitácora. Después la puedes volver a agregar."
							value={reason}
							onChange={(e) => setReason(e.target.value)}
							error={cancelProblem?.fieldError("reason")}
						/>
						{cancel.error && !cancelProblem?.problem.errors && (
							<Message tone="fail" title="No se pudo quitar">
								{cancelProblem?.problem.detail ?? "Intenta de nuevo."}
							</Message>
						)}
						<div className="controls">
							<Button type="submit" size="field" variant="danger" disabled={cancel.isPending}>
								{cancel.isPending ? "Quitando…" : "Quitar del mes"}
							</Button>
						</div>
					</form>
				)}
				{entry.order && (
					<Link
						to="/ordenes/$id"
						params={{ id: entry.order.id }}
						className="font-semibold text-brand"
					>
						Abrir la orden {entry.order.code}
					</Link>
				)}
			</div>
		</Dialog>
	);
}
