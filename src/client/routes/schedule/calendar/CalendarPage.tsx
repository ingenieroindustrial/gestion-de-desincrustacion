import type { DragEndEvent } from "@dnd-kit/core";
import { WarningIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import type { Role } from "../../../../shared/auth/roles.ts";
import { formatInteger, formatIsoDay, formatMonth } from "../../../../shared/format.ts";
import {
	calendarRange,
	type CalendarView,
	DENSITY_LABELS,
	densityLevel,
	hhmmOf,
	monthGrid,
	stepAnchor,
	timelineHours,
	weekDates,
	windowStartingAt,
} from "../../../../shared/scheduling/calendar.ts";
import { holidayDates } from "../../../../shared/scheduling/holidays.ts";
import { isoWeekday, WEEKDAY_LABELS } from "../../../../shared/scheduling/recurrence.ts";
import { minutesOfDay } from "../../../../shared/schemas/common.ts";
import { bogotaHhmm } from "../../../../shared/schemas/work-orders.ts";
import { Button, buttonClasses } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { EmptyState, Message } from "../../../ui/Message.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { Select } from "../../../ui/Select.tsx";
import { type Site, useCatalogList } from "../../catalog/api.ts";
import { PageHeader } from "../../common/PageHeader.tsx";
import { useHolidays } from "../plans/api.ts";
import { type CalendarCrew, type CalendarOrder, targetOf, useCalendar } from "./api.ts";
import {
	DragArea,
	DropZone,
	MoveDialog,
	type MoveNotice,
	MoveMessage,
	OrderChip,
	PeriodNav,
	problemText,
	SiteSelect,
	timeRange,
	todayInBogota,
	useMover,
} from "./parts.tsx";

const VIEWS = [
	{ value: "month", label: "Mes" },
	{ value: "week", label: "Semana" },
	{ value: "day", label: "Día" },
] as const satisfies ReadonlyArray<{ value: CalendarView; label: string }>;

/** Órdenes que caben en una celda del mes antes de «y N más». */
const MONTH_CHIPS = 3;

const dayTitle = (date: string) => `${WEEKDAY_LABELS[isoWeekday(date)]} ${formatIsoDay(date)}`;

function periodLabel(view: CalendarView, anchor: string) {
	if (view === "month") return formatMonth(anchor.slice(0, 7));
	if (view === "day") return dayTitle(anchor);
	const days = weekDates(anchor);
	return `Semana del ${formatIsoDay(days[0] ?? anchor)} al ${formatIsoDay(days[6] ?? anchor)}`;
}

/** Capacidad de las cuadrillas que trabajan ese día de la semana. */
function capacityOn(date: string, crews: CalendarCrew[], holiday: boolean) {
	if (holiday) return 0;
	const day = String(isoWeekday(date));
	return crews
		.filter((c) => c.workDays.split(",").includes(day))
		.reduce((s, c) => s + c.capacityMinutes, 0);
}

/**
 * Calendario de la programación (§4.2): mes, semana y día con densidad de carga.
 * Se arrastra una orden a otro día u hora, o se usa «Mover a…» con teclado o en el teléfono.
 */
export function CalendarPage({ roles }: { roles: Role[] }) {
	const canWrite = roles.some((r) => r === "coordinator" || r === "admin");
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const [siteChoice, setSiteChoice] = useState("");
	const siteId = siteChoice || sites.data?.find((s) => s.active)?.id || "";
	const [view, setView] = useState<CalendarView>("month");
	const [anchor, setAnchor] = useState(todayInBogota);
	const [crewId, setCrewId] = useState("");
	const range = calendarRange(view, anchor);
	const calendar = useCalendar(siteId, range.from, range.to, crewId);
	const years = [...new Set([range.from.slice(0, 4), range.to.slice(0, 4)])].map(Number);
	const holidaysA = useHolidays(years[0] ?? new Date().getFullYear());
	const holidaysB = useHolidays(years[1] ?? years[0] ?? new Date().getFullYear());
	const holidays = useMemo(
		() =>
			holidayDates(
				range.from,
				range.to,
				[...(holidaysA.data?.items ?? []), ...(holidaysB.data?.items ?? [])]
					.filter((h) => h.source === "added" || h.disabled)
					.map((h) => ({
						date: h.date,
						name: h.name,
						kind: h.disabled ? "disabled" : "added",
					})),
			),
		[range.from, range.to, holidaysA.data, holidaysB.data],
	);
	const [notice, setNotice] = useState<MoveNotice | null>(null);
	const [open, setOpen] = useState<CalendarOrder | null>(null);
	const [dialogError, setDialogError] = useState<string | null>(null);
	const mover = useMover(setNotice);
	const crews = calendar.data?.crews ?? [];
	const orders = calendar.data?.items ?? [];
	const byDate = useMemo(() => {
		const map = new Map<string, CalendarOrder[]>();
		for (const o of orders) map.set(o.scheduledDate, [...(map.get(o.scheduledDate) ?? []), o]);
		return map;
	}, [orders]);
	const visibleCrews = crewId ? crews.filter((c) => c.id === crewId) : crews;

	const onDragEnd = ({ active, over }: DragEndEvent) => {
		const order = active.data.current?.order as CalendarOrder | undefined;
		if (!order || !over) return;
		const from = targetOf(order);
		const data = over.data.current as { date?: string; hour?: number } | undefined;
		if (!data?.date) return;
		let target = { ...from, date: data.date };
		if (data.hour !== undefined) {
			const shifted = windowStartingAt(from.start, from.end, hhmmOf(data.hour * 60));
			if (!shifted) {
				setNotice({
					tone: "fail",
					text: `${order.code}: la orden no cabe antes de la medianoche.`,
				});
				return;
			}
			target = { ...target, ...shifted };
		}
		if (target.date === from.date && target.start === from.start) return;
		mover.mutate({ order, target });
	};
	const describe = (id: string | number | undefined) => {
		const [kind, date, hour] = String(id).split(":");
		if (kind === "hour" && date) return `${dayTitle(date)}, ${hour ?? ""}:00`;
		return date ? dayTitle(date) : "un destino";
	};

	return (
		<div className="flex flex-col">
			<PageHeader
				title="Calendario"
				eyebrow="Programación"
				actions={
					<>
						<Link to="/programacion" className={buttonClasses("quiet")}>
							Tabla
						</Link>
						<Link to="/programacion/cuadrillas" className={buttonClasses("secondary")}>
							Línea de tiempo por cuadrilla
						</Link>
					</>
				}
			>
				Carga por día frente a la capacidad de las cuadrillas. Arrastre una orden para cambiarla de
				día o use «Mover a…».
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-5 md:px-8">
				<div className="flex flex-wrap items-end gap-3">
					<SiteSelect sites={sites.data ?? []} value={siteId} onChange={setSiteChoice} />
					<Select
						label="Cuadrilla"
						className="w-full sm:w-56"
						value={crewId}
						onChange={(e) => setCrewId(e.target.value)}
						placeholder="Todas"
						options={[
							...crews.map((c) => ({ value: c.id, label: c.name })),
							{ value: "none", label: "Sin cuadrilla" },
						]}
					/>
					<div className="w-full sm:w-64">
						<Segmented legend="Vista" options={VIEWS} value={view} onChange={setView} />
					</div>
				</div>
				<PeriodNav
					label={periodLabel(view, anchor)}
					onPrev={() => setAnchor((a) => stepAnchor(view, a, -1))}
					onNext={() => setAnchor((a) => stepAnchor(view, a, 1))}
					onToday={() => setAnchor(todayInBogota())}
					prevLabel={
						view === "month" ? "Mes anterior" : view === "week" ? "Semana anterior" : "Día anterior"
					}
					nextLabel={
						view === "month"
							? "Mes siguiente"
							: view === "week"
								? "Semana siguiente"
								: "Día siguiente"
					}
				/>
				<div aria-live="polite">
					<MoveMessage
						notice={notice}
						busy={mover.isPending}
						onUndo={(u) => mover.mutate({ order: u.order, target: u.target, undoing: true })}
					/>
				</div>
				{calendar.isError && (
					<Message tone="fail" title="No se pudo cargar el calendario">
						{problemText(calendar.error)}
					</Message>
				)}
				{calendar.data?.truncated && (
					<Message tone="caution" title="Hay más órdenes de las que se muestran">
						Filtre por cuadrilla o cambie a la vista de semana para verlas todas.
					</Message>
				)}
				{!siteId ? (
					<EmptyState title="Elija una sede">El calendario muestra una sede a la vez.</EmptyState>
				) : (
					<DragArea onDragEnd={onDragEnd} describe={describe}>
						<div className={cx(calendar.isFetching && "opacity-90 transition-opacity")}>
							{view === "month" && (
								<MonthView
									anchor={anchor}
									byDate={byDate}
									crews={visibleCrews}
									holidays={holidays}
									canWrite={canWrite}
									onOpen={setOpen}
									onDay={(date) => {
										setAnchor(date);
										setView("day");
									}}
								/>
							)}
							{view === "week" && (
								<WeekView
									anchor={anchor}
									byDate={byDate}
									crews={visibleCrews}
									holidays={holidays}
									canWrite={canWrite}
									onOpen={setOpen}
								/>
							)}
							{view === "day" && (
								<DayView
									date={anchor}
									orders={byDate.get(anchor) ?? []}
									crews={visibleCrews}
									holiday={holidays.has(anchor)}
									canWrite={canWrite}
									onOpen={setOpen}
								/>
							)}
						</div>
					</DragArea>
				)}
				<Legend />
			</div>
			<MoveDialog
				order={open}
				crews={crews}
				canWrite={canWrite}
				onClose={() => {
					setOpen(null);
					setDialogError(null);
				}}
				pending={mover.isPending}
				error={dialogError}
				onMove={(order, target) => {
					setDialogError(null);
					mover.mutate(
						{ order, target },
						{
							onSuccess: () => setOpen(null),
							onError: (e) => setDialogError(problemText(e)),
						},
					);
				}}
			/>
		</div>
	);
}

function Legend() {
	return (
		<ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-graphite">
			<li className="flex items-center gap-1.5">
				<span aria-hidden="true" className="h-3 w-1 bg-brand" /> Prioridad normal o baja
			</li>
			<li className="flex items-center gap-1.5">
				<span aria-hidden="true" className="h-3 w-1 bg-fail" /> Prioridad alta
			</li>
			<li className="flex items-center gap-1.5">
				<span aria-hidden="true" className="h-3 w-1 bg-graphite" /> Ya empezó (no se mueve)
			</li>
			<li>Barra de cada día: minutos estándar frente a la capacidad de las cuadrillas.</li>
		</ul>
	);
}

/** Barra de densidad con su texto; el nivel también se dice en palabras. */
function Density({ minutes, capacity }: { minutes: number; capacity: number }) {
	const level = densityLevel(minutes, capacity);
	const ratio = capacity > 0 ? Math.min(minutes / capacity, 1) : minutes > 0 ? 1 : 0;
	return (
		<span className="flex flex-col gap-0.5">
			<span className="sr-only">
				{DENSITY_LABELS[level]}: {formatInteger(minutes)} de {formatInteger(capacity)} minutos.
			</span>
			<span
				aria-hidden="true"
				className="block h-1 w-full overflow-hidden rounded-full bg-paper-sunk"
			>
				<span
					className={cx(
						"block h-full",
						level === "over" ? "bg-fail" : level === "high" ? "bg-caution" : "bg-brand",
					)}
					style={{ width: `${Math.round(ratio * 100)}%` }}
				/>
			</span>
		</span>
	);
}

function DayFlags({
	overloaded,
	holiday,
	noShift,
}: {
	overloaded: boolean;
	holiday: boolean;
	noShift: boolean;
}) {
	const text = overloaded
		? holiday
			? "Festivo con órdenes"
			: noShift
				? "Sin turno"
				: "Sobrecarga"
		: holiday
			? "Festivo"
			: null;
	if (!text) return null;
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1 text-xs font-semibold",
				overloaded ? "text-fail" : "text-graphite",
			)}
		>
			{overloaded && <WarningIcon aria-hidden="true" size={12} weight="fill" />}
			{text}
		</span>
	);
}

interface ViewProps {
	byDate: Map<string, CalendarOrder[]>;
	crews: CalendarCrew[];
	holidays: ReadonlySet<string>;
	canWrite: boolean;
	onOpen: (o: CalendarOrder) => void;
}

function dayStats(date: string, list: CalendarOrder[], crews: CalendarCrew[], holiday: boolean) {
	const minutes = list.reduce((s, o) => s + o.minutes, 0);
	const capacity = capacityOn(date, crews, holiday);
	return { minutes, capacity, overloaded: minutes > 0 && minutes > capacity };
}

function MonthView({
	anchor,
	onDay,
	...props
}: ViewProps & { anchor: string; onDay: (d: string) => void }) {
	const month = anchor.slice(0, 7);
	const weeks = monthGrid(month);
	const { byDate, crews, holidays, canWrite, onOpen } = props;
	return (
		<>
			<table className="hidden w-full table-fixed border-collapse text-sm md:table">
				<caption className="sr-only">{formatMonth(month)}</caption>
				<thead>
					<tr>
						{[1, 2, 3, 4, 5, 6, 7].map((w) => (
							<th
								key={w}
								scope="col"
								className="pb-1.5 text-left text-xs font-semibold text-graphite"
							>
								<abbr title={WEEKDAY_LABELS[w as 1]} className="no-underline">
									{WEEKDAY_LABELS[w as 1].slice(0, 3)}
								</abbr>
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{weeks.map((week) => (
						<tr key={week[0]}>
							{week.map((date) => {
								const list = byDate.get(date) ?? [];
								const holiday = holidays.has(date);
								const s = dayStats(date, list, crews, holiday);
								const outside = date.slice(0, 7) !== month;
								return (
									<DropZone
										key={date}
										as="td"
										id={`day:${date}`}
										data={{ date }}
										className={cx(
											"h-36 border border-rule p-1.5 align-top",
											outside && "bg-paper-sunk/60",
											s.overloaded && "bg-fail/5",
										)}
									>
										<div className="flex h-full flex-col gap-1">
											<div className="flex items-start justify-between gap-1">
												<button
													type="button"
													onClick={() => onDay(date)}
													className={cx(
														"rounded-xs px-1 font-mono text-xs tabular-nums hover:bg-paper-sunk",
														date === todayInBogota()
															? "bg-ink font-semibold text-paper hover:bg-ink"
															: "text-graphite",
													)}
												>
													<span className="sr-only">Ver el día {dayTitle(date)}</span>
													<span aria-hidden="true">{Number(date.slice(8))}</span>
												</button>
												<DayFlags
													overloaded={s.overloaded}
													holiday={holiday}
													noShift={s.capacity === 0}
												/>
											</div>
											{list.length > 0 && (
												<>
													<span className="flex items-baseline justify-between gap-1 text-xs">
														<span className="font-semibold tabular-nums">
															{formatInteger(list.length)} OD
														</span>
														<span className="text-graphite tabular-nums">
															{formatInteger(s.minutes)} min
														</span>
													</span>
													<Density minutes={s.minutes} capacity={s.capacity} />
													<div className="flex min-w-0 flex-col gap-1">
														{list.slice(0, MONTH_CHIPS).map((o) => (
															<OrderChip
																key={o.id}
																order={o}
																canWrite={canWrite}
																onOpen={onOpen}
																compact
															/>
														))}
													</div>
													{list.length > MONTH_CHIPS && (
														<button
															type="button"
															onClick={() => onDay(date)}
															className="self-start rounded-xs px-1 text-xs font-semibold text-brand hover:bg-paper-sunk"
														>
															y {formatInteger(list.length - MONTH_CHIPS)} más
															<span className="sr-only"> el {dayTitle(date)}</span>
														</button>
													)}
												</>
											)}
										</div>
									</DropZone>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
			<div className="md:hidden">
				<Agenda dates={weeks.flat().filter((d) => d.slice(0, 7) === month)} {...props} />
			</div>
		</>
	);
}

function WeekView({ anchor, ...props }: ViewProps & { anchor: string }) {
	const days = weekDates(anchor);
	const { byDate, crews, holidays, canWrite, onOpen } = props;
	return (
		<>
			<div className="hidden grid-cols-7 border-t border-l border-rule lg:grid">
				{days.map((date) => {
					const list = byDate.get(date) ?? [];
					const holiday = holidays.has(date);
					const s = dayStats(date, list, crews, holiday);
					return (
						<section
							key={date}
							aria-label={dayTitle(date)}
							className="flex min-w-0 flex-col border-r border-b border-rule"
						>
							<header
								className={cx(
									"flex flex-col gap-1 border-b border-rule px-2 py-2",
									s.overloaded && "bg-fail/5",
								)}
							>
								<span className="flex items-baseline justify-between gap-1">
									<span className="text-sm font-semibold">
										{WEEKDAY_LABELS[isoWeekday(date)].slice(0, 3)}{" "}
										<span className="tabular-nums">{formatIsoDay(date).slice(0, 5)}</span>
									</span>
									<DayFlags
										overloaded={s.overloaded}
										holiday={holiday}
										noShift={s.capacity === 0}
									/>
								</span>
								<span className="text-xs whitespace-nowrap text-graphite tabular-nums">
									{formatInteger(list.length)} OD · {formatInteger(s.minutes)}/
									{formatInteger(s.capacity)} min
								</span>
								<Density minutes={s.minutes} capacity={s.capacity} />
							</header>
							<DropZone
								id={`day:${date}`}
								data={{ date }}
								className="flex min-h-80 flex-1 flex-col gap-1 p-1.5"
							>
								{list.map((o) => (
									<OrderChip key={o.id} order={o} canWrite={canWrite} onOpen={onOpen} />
								))}
								{list.length === 0 && (
									<span className="px-1 text-xs text-graphite">Sin órdenes</span>
								)}
							</DropZone>
						</section>
					);
				})}
			</div>
			<div className="lg:hidden">
				<Agenda dates={days} {...props} showEmpty />
			</div>
		</>
	);
}

/** Vista de día: una fila por hora; soltar en una hora cambia el inicio y conserva la duración. */
function DayView({
	date,
	orders,
	crews,
	holiday,
	canWrite,
	onOpen,
}: {
	date: string;
	orders: CalendarOrder[];
	crews: CalendarCrew[];
	holiday: boolean;
	canWrite: boolean;
	onOpen: (o: CalendarOrder) => void;
}) {
	const s = dayStats(date, orders, crews, holiday);
	const spans = orders.map((o) => ({
		start: minutesOfDay(bogotaHhmm(o.windowStart)),
		end: minutesOfDay(bogotaHhmm(o.windowEnd)),
	}));
	const [fromH, toH] = timelineHours(spans);
	const hours = Array.from({ length: toH - fromH }, (_, i) => fromH + i);
	const byHour = new Map<number, CalendarOrder[]>();
	for (const o of orders) {
		const h = Math.floor(minutesOfDay(bogotaHhmm(o.windowStart)) / 60);
		byHour.set(h, [...(byHour.get(h) ?? []), o]);
	}
	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
				<span className="font-semibold tabular-nums">
					{formatInteger(orders.length)} {orders.length === 1 ? "orden" : "órdenes"}
				</span>
				<span className="text-graphite tabular-nums">
					{formatInteger(s.minutes)} de {formatInteger(s.capacity)} min de capacidad
				</span>
				<DayFlags overloaded={s.overloaded} holiday={holiday} noShift={s.capacity === 0} />
				<span className="w-full max-w-xs">
					<Density minutes={s.minutes} capacity={s.capacity} />
				</span>
			</div>
			<ol className="flex flex-col border-t border-rule">
				{hours.map((h) => {
					const list = byHour.get(h) ?? [];
					return (
						<li key={h} className="grid grid-cols-[3.5rem_1fr] border-b border-rule">
							<span className="py-2 pr-2 font-mono text-xs text-graphite tabular-nums">
								{hhmmOf(h * 60)}
							</span>
							<DropZone
								id={`hour:${date}:${String(h).padStart(2, "0")}`}
								data={{ date, hour: h }}
								className="grid min-h-11 grid-cols-1 gap-1 py-1 sm:grid-cols-2 xl:grid-cols-3"
							>
								{list.map((o) => (
									<OrderChip key={o.id} order={o} canWrite={canWrite} onOpen={onOpen} />
								))}
							</DropZone>
						</li>
					);
				})}
			</ol>
		</div>
	);
}

/** Agenda para pantallas angostas: días con órdenes y «Mover a…» al tocar cada una. */
function Agenda({
	dates,
	byDate,
	crews,
	holidays,
	onOpen,
	showEmpty = false,
}: ViewProps & { dates: string[]; showEmpty?: boolean }) {
	const [showPast, setShowPast] = useState(false);
	const withOrders = dates.filter((d) => showEmpty || (byDate.get(d)?.length ?? 0) > 0);
	// En el teléfono la agenda del mes empieza hoy; los días pasados quedan a un toque.
	const today = todayInBogota();
	const past = withOrders.filter((d) => d < today);
	const hidePast = !showPast && past.length > 0 && past.length < withOrders.length;
	const shown = hidePast ? withOrders.filter((d) => d >= today) : withOrders;
	if (shown.length === 0)
		return (
			<EmptyState title="No hay órdenes en el período">Cambie de mes o de cuadrilla.</EmptyState>
		);
	return (
		<div className="flex flex-col gap-4">
			{hidePast && (
				<Button variant="secondary" className="self-start" onClick={() => setShowPast(true)}>
					Mostrar {past.length} {past.length === 1 ? "día anterior" : "días anteriores"}
				</Button>
			)}
			<ol className="flex flex-col gap-5">
				{shown.map((date) => {
					const list = byDate.get(date) ?? [];
					const holiday = holidays.has(date);
					const s = dayStats(date, list, crews, holiday);
					return (
						<li key={date} className="flex flex-col gap-2">
							<div className="flex flex-col gap-1 border-b border-rule pb-1.5">
								<span className="flex items-baseline justify-between gap-2">
									<h3 className="font-semibold tabular-nums">{dayTitle(date)}</h3>
									<DayFlags
										overloaded={s.overloaded}
										holiday={holiday}
										noShift={s.capacity === 0}
									/>
								</span>
								<span className="text-sm text-graphite tabular-nums">
									{formatInteger(list.length)} OD · {formatInteger(s.minutes)} de{" "}
									{formatInteger(s.capacity)} min
								</span>
								<Density minutes={s.minutes} capacity={s.capacity} />
							</div>
							{list.length === 0 ? (
								<p className="text-sm text-graphite">Sin órdenes.</p>
							) : (
								<ul className="flex flex-col divide-y divide-rule">
									{list.map((o) => (
										<li key={o.id}>
											<button
												type="button"
												onClick={() => onOpen(o)}
												className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left hover:bg-paper-sunk"
											>
												<span className="flex min-w-0 flex-col">
													<span className="truncate font-semibold">{o.assetName}</span>
													<span className="truncate text-sm text-graphite">
														{o.code} · {o.unitName} · {o.crewName ?? "Sin cuadrilla"}
													</span>
												</span>
												<span className="shrink-0 font-mono text-sm tabular-nums">
													{timeRange(o)}
												</span>
											</button>
										</li>
									))}
								</ul>
							)}
						</li>
					);
				})}
			</ol>
		</div>
	);
}
