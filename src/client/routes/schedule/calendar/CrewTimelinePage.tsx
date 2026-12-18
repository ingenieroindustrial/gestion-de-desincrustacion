import type { DragEndEvent } from "@dnd-kit/core";
import { Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import type { Role } from "../../../../shared/auth/roles.ts";
import { formatInteger, formatIsoDay } from "../../../../shared/format.ts";
import {
	type CrewDaySlot,
	hhmmOf,
	layoutLanes,
	moveWindowStart,
	sequenceCrewDay,
	timelineHours,
} from "../../../../shared/scheduling/calendar.ts";
import { isoWeekday, WEEKDAY_LABELS } from "../../../../shared/scheduling/recurrence.ts";
import { minutesOfDay } from "../../../../shared/schemas/common.ts";
import { addDays, bogotaHhmm } from "../../../../shared/schemas/work-orders.ts";
import { buttonClasses } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { EmptyState, Message } from "../../../ui/Message.tsx";
import { type Site, useCatalogList } from "../../catalog/api.ts";
import { PageHeader } from "../../common/PageHeader.tsx";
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

/** Alto de un carril de la línea de tiempo, en px. */
const LANE = 40;
const NO_CREW = "none";

const dayTitle = (date: string) => `${WEEKDAY_LABELS[isoWeekday(date)]} ${formatIsoDay(date)}`;

interface Row {
	id: string;
	name: string;
	crew: CalendarCrew | null;
	orders: CalendarOrder[];
	/** Ejecución estimada de cada orden (una tras otra, desde el inicio de su ventana). */
	slots: Map<string, CrewDaySlot>;
}

const slotsOf = (orders: CalendarOrder[]) =>
	sequenceCrewDay(
		orders.map((o) => ({ ...span(o), minutes: o.minutes, priority: o.priority, code: o.code })),
	);

const span = (o: CalendarOrder) => ({
	id: o.id,
	start: minutesOfDay(bogotaHhmm(o.windowStart)),
	end: minutesOfDay(bogotaHhmm(o.windowEnd)),
});

/**
 * Línea de tiempo por cuadrilla (Gantt, §4.2): un día, una fila por cuadrilla. Arrastrar
 * a lo largo cambia la hora (en pasos de 15 min); a otra fila, cambia la cuadrilla.
 */
export function CrewTimelinePage({ roles }: { roles: Role[] }) {
	const canWrite = roles.some((r) => r === "coordinator" || r === "admin");
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const [siteChoice, setSiteChoice] = useState("");
	const siteId = siteChoice || sites.data?.find((s) => s.active)?.id || "";
	const [date, setDate] = useState(todayInBogota);
	const calendar = useCalendar(siteId, date, date);
	const [notice, setNotice] = useState<MoveNotice | null>(null);
	const [open, setOpen] = useState<CalendarOrder | null>(null);
	const [dialogError, setDialogError] = useState<string | null>(null);
	const mover = useMover(setNotice);
	const track = useRef<HTMLDivElement>(null);
	const crews = calendar.data?.crews ?? [];
	const orders = calendar.data?.items ?? [];

	const rows = useMemo<Row[]>(() => {
		const list: Row[] = crews.map((c) => {
			const mine = orders.filter((o) => o.crewId === c.id);
			return { id: c.id, name: c.name, crew: c, orders: mine, slots: slotsOf(mine) };
		});
		const loose = orders.filter((o) => !o.crewId || !crews.some((c) => c.id === o.crewId));
		if (loose.length > 0)
			list.push({
				id: NO_CREW,
				name: "Sin cuadrilla",
				crew: null,
				orders: loose,
				slots: slotsOf(loose),
			});
		return list;
	}, [crews, orders]);
	const [fromH, toH] = timelineHours([
		...rows.flatMap((r) => [...r.slots.values()]),
		...crews.map((c) => ({ start: minutesOfDay(c.shiftStart), end: minutesOfDay(c.shiftEnd) })),
	]);
	const total = (toH - fromH) * 60;
	const hours = Array.from({ length: toH - fromH + 1 }, (_, i) => fromH + i);

	const onDragEnd = ({ active, over, delta }: DragEndEvent) => {
		const order = active.data.current?.order as CalendarOrder | undefined;
		if (!order) return;
		const from = targetOf(order);
		const width = track.current?.getBoundingClientRect().width ?? 0;
		const minutes = width > 0 ? (delta.x / width) * total : 0;
		const moved = moveWindowStart(from.start, from.end, minutes, order.minutes);
		if (!moved) {
			setNotice({ tone: "fail", text: `${order.code}: la nueva hora no cabe en el día.` });
			return;
		}
		const shifted = Math.abs(minutes) < 7.5 ? { start: from.start, end: from.end } : moved;
		const rowId = (over?.data.current as { crewId?: string } | undefined)?.crewId;
		const crewId = rowId && rowId !== NO_CREW ? rowId : from.crewId;
		const target = { ...from, ...shifted, crewId };
		if (target.start === from.start && target.crewId === from.crewId) return;
		mover.mutate({ order, target });
	};
	const describe = (id: string | number | undefined) => {
		const row = rows.find((r) => `crew:${r.id}` === String(id));
		return row ? `la fila ${row.name}` : "un destino";
	};

	return (
		<div className="flex flex-col">
			<PageHeader
				title="Línea de tiempo por cuadrilla"
				eyebrow="Programación"
				actions={
					<>
						<Link to="/programacion" className={buttonClasses("quiet")}>
							Tabla
						</Link>
						<Link to="/programacion/calendario" className={buttonClasses("secondary")}>
							Calendario
						</Link>
					</>
				}
			>
				Jornada estimada: las órdenes una tras otra con su tiempo estándar. Arrastre a lo largo para
				cambiar desde qué hora se puede hacer, o a otra fila para cambiar la cuadrilla.
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-5 md:px-8">
				<div className="flex flex-wrap items-end gap-3">
					<SiteSelect sites={sites.data ?? []} value={siteId} onChange={setSiteChoice} />
				</div>
				<PeriodNav
					label={dayTitle(date)}
					onPrev={() => setDate((d) => addDays(d, -1))}
					onNext={() => setDate((d) => addDays(d, 1))}
					onToday={() => setDate(todayInBogota())}
					prevLabel="Día anterior"
					nextLabel="Día siguiente"
				/>
				<div aria-live="polite">
					<MoveMessage
						notice={notice}
						busy={mover.isPending}
						onUndo={(u) => mover.mutate({ order: u.order, target: u.target, undoing: true })}
					/>
				</div>
				{calendar.isError && (
					<Message tone="fail" title="No se pudo cargar la línea de tiempo">
						{problemText(calendar.error)}
					</Message>
				)}
				{!siteId ? (
					<EmptyState title="Elija una sede">
						La línea de tiempo muestra una sede a la vez.
					</EmptyState>
				) : rows.length === 0 ? (
					<EmptyState title="No hay cuadrillas activas en la sede">
						Cree las cuadrillas en el catálogo para repartir las órdenes.
					</EmptyState>
				) : (
					<>
						<DragArea onDragEnd={onDragEnd} describe={describe}>
							<div
								className={cx(
									"hidden flex-col border-t border-rule lg:flex",
									calendar.isFetching && "opacity-90 transition-opacity",
								)}
							>
								<div className="grid grid-cols-[12rem_1fr] border-b border-rule">
									<span className="py-1.5 text-xs font-semibold text-graphite">Cuadrilla</span>
									<div ref={track} className="relative h-7" aria-hidden="true">
										{hours.slice(1, -1).map((h) => (
											<span
												key={h}
												className="absolute top-1.5 -translate-x-1/2 font-mono text-xs text-graphite tabular-nums"
												style={{ left: `${(((h - fromH) * 60) / total) * 100}%` }}
											>
												{hhmmOf(h * 60)}
											</span>
										))}
									</div>
								</div>
								{rows.map((row) => (
									<TimelineRow
										key={row.id}
										row={row}
										fromH={fromH}
										total={total}
										hours={hours}
										canWrite={canWrite}
										onOpen={setOpen}
									/>
								))}
							</div>
						</DragArea>
						<CrewLists rows={rows} onOpen={setOpen} />
					</>
				)}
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
						{ onSuccess: () => setOpen(null), onError: (e) => setDialogError(problemText(e)) },
					);
				}}
			/>
		</div>
	);
}

function TimelineRow({
	row,
	fromH,
	total,
	hours,
	canWrite,
	onOpen,
}: {
	row: Row;
	fromH: number;
	total: number;
	hours: number[];
	canWrite: boolean;
	onOpen: (o: CalendarOrder) => void;
}) {
	// Una barra mide al menos un 3 % del día (unos 28 px): las que se tocarían bajan de carril.
	const minSpan = total * 0.03;
	const lanes = layoutLanes(
		[...row.slots.entries()].map(([id, s]) => ({
			id,
			start: s.start,
			end: Math.max(s.end, s.start + minSpan),
		})),
	);
	const laneCount = Math.max(1, ...[...lanes.values()].map((l) => l.lanes));
	const minutes = row.orders.reduce((s, o) => s + o.minutes, 0);
	const capacity = row.crew?.capacityMinutes ?? 0;
	const over = row.crew !== null && minutes > capacity;
	const late = row.orders.filter((o) => row.slots.get(o.id)?.late).length;
	const pct = (m: number) => `${((m - fromH * 60) / total) * 100}%`;
	const shift = row.crew
		? { start: minutesOfDay(row.crew.shiftStart), end: minutesOfDay(row.crew.shiftEnd) }
		: null;
	return (
		<section aria-label={row.name} className="grid grid-cols-[12rem_1fr] border-b border-rule">
			<div className="flex flex-col justify-center gap-0.5 py-2 pr-3">
				<span className="truncate font-semibold">{row.name}</span>
				{row.crew && (
					<span className="text-xs text-graphite tabular-nums">
						Turno {row.crew.shiftStart}–{row.crew.shiftEnd}
					</span>
				)}
				<span
					className={cx("text-xs tabular-nums", over ? "font-semibold text-fail" : "text-graphite")}
				>
					{formatInteger(row.orders.length)} OD · {formatInteger(minutes)}
					{row.crew ? ` de ${formatInteger(capacity)} min` : " min"}
					{over && " · Sobrecarga"}
				</span>
				{late > 0 && (
					<span className="text-xs font-semibold text-caution">
						{formatInteger(late)} {late === 1 ? "terminaría" : "terminarían"} fuera de su ventana
					</span>
				)}
			</div>
			<DropZone id={`crew:${row.id}`} data={{ crewId: row.id }} className="relative py-1">
				<div className="relative" style={{ height: laneCount * LANE }}>
					{shift && (
						<>
							<span
								aria-hidden="true"
								className="absolute inset-y-0 left-0 bg-paper-sunk"
								style={{ width: pct(shift.start) }}
							/>
							<span
								aria-hidden="true"
								className="absolute inset-y-0 right-0 bg-paper-sunk"
								style={{ left: pct(shift.end) }}
							/>
						</>
					)}
					{hours.map((h) => (
						<span
							key={h}
							aria-hidden="true"
							className="absolute inset-y-0 w-px bg-rule"
							style={{ left: pct(h * 60) }}
						/>
					))}
					{row.orders.map((o) => {
						const slot = row.slots.get(o.id);
						if (!slot) return null;
						const lane = lanes.get(o.id)?.lane ?? 0;
						return (
							<OrderChip
								key={o.id}
								order={o}
								canWrite={canWrite}
								onOpen={onOpen}
								compact
								bar
								late={slot.late}
								className="absolute"
								style={{
									left: pct(slot.start),
									width: `${(Math.max(slot.end - slot.start, minSpan) / total) * 100}%`,
									top: lane * LANE + 2,
									height: LANE - 4,
								}}
							/>
						);
					})}
				</div>
			</DropZone>
		</section>
	);
}

/** En pantallas angostas: una lista por cuadrilla, con «Mover a…» al tocar cada orden. */
function CrewLists({ rows, onOpen }: { rows: Row[]; onOpen: (o: CalendarOrder) => void }) {
	return (
		<div className="flex flex-col gap-6 lg:hidden">
			{rows.map((row) => {
				const minutes = row.orders.reduce((s, o) => s + o.minutes, 0);
				const capacity = row.crew?.capacityMinutes ?? 0;
				const over = row.crew !== null && minutes > capacity;
				return (
					<section key={row.id} aria-label={row.name} className="flex flex-col gap-2">
						<div className="flex items-baseline justify-between gap-2 border-b border-rule pb-1.5">
							<h2 className="font-semibold">{row.name}</h2>
							<span
								className={cx(
									"text-sm tabular-nums",
									over ? "font-semibold text-fail" : "text-graphite",
								)}
							>
								{formatInteger(minutes)}
								{row.crew ? ` de ${formatInteger(capacity)} min` : " min"}
								{over && " · Sobrecarga"}
							</span>
						</div>
						{row.orders.length === 0 ? (
							<p className="text-sm text-graphite">Sin órdenes este día.</p>
						) : (
							<ul className="flex flex-col divide-y divide-rule">
								{row.orders.map((o) => (
									<li key={o.id}>
										<button
											type="button"
											onClick={() => onOpen(o)}
											className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left hover:bg-paper-sunk"
										>
											<span className="flex min-w-0 flex-col">
												<span className="truncate font-semibold">{o.assetName}</span>
												<span className="truncate text-sm text-graphite">
													{o.code} · {o.unitName}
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
					</section>
				);
			})}
		</div>
	);
}
