import {
	DndContext,
	DragOverlay,
	type DragEndEvent,
	PointerSensor,
	useDraggable,
	useDroppable,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import { useState } from "react";
import { formatIsoDay } from "../../../shared/format.ts";
import { isoWeekday, monthGrid, WEEKDAY_LABELS } from "../../../shared/scheduling/days.ts";
import { cx } from "../../ui/cx.ts";
import { step } from "../../ui/motion.tsx";
import { hours } from "../../../shared/scheduling/day-limit.ts";
import { type Entry, groupByDate } from "./month-model.ts";
import { ENTRY_STATES } from "./MonthList.tsx";

/**
 * El mes en calendario. Se arrastra una ficha a otro día; con teclado, la ficha abre el
 * cambio de fecha, que hace lo mismo.
 */
export function MonthCalendar({
	entries,
	month,
	today,
	holidays,
	names,
	onMove,
	onOpen,
}: {
	entries: readonly Entry[];
	month: string;
	today: string;
	holidays: ReadonlyMap<string, string>;
	names: { one: string; many: string };
	onMove: (entry: Entry, date: string) => void;
	onOpen: (entry: Entry) => void;
}) {
	const [dragging, setDragging] = useState<Entry | null>(null);
	const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
	const byDate = new Map(groupByDate(entries));
	const pending = byDate.get("") ?? [];
	const load = (list: readonly Entry[]) => list.reduce((sum, e) => sum + e.asset.minutes, 0);
	const max = Math.max(1, ...[...byDate].filter(([d]) => d).map(([, l]) => load(l)));
	const drop = (event: DragEndEvent) => {
		setDragging(null);
		const entry = entries.find((e) => e.asset.id === event.active.id);
		if (entry && event.over) onMove(entry, String(event.over.id));
	};
	return (
		<DndContext
			sensors={sensors}
			onDragStart={(e) => setDragging(entries.find((x) => x.asset.id === e.active.id) ?? null)}
			onDragEnd={drop}
			onDragCancel={() => setDragging(null)}
		>
			<div className="flex flex-col gap-4">
				{pending.length > 0 && (
					<section aria-label="Sin programar" className="surface flex flex-col gap-3 p-4">
						<h3 className="text-sm font-semibold">
							Sin programar: {pending.length} {pending.length === 1 ? names.one : names.many}
						</h3>
						<ul className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
							{pending.map((e) => (
								<Chip key={e.asset.id} entry={e} onOpen={onOpen} />
							))}
						</ul>
					</section>
				)}
				<div className="surface overflow-hidden">
					<div className="grid grid-cols-[repeat(5,minmax(0,1fr))_repeat(2,minmax(0,0.45fr))] border-b border-ink bg-paper-sunk">
						{Object.values(WEEKDAY_LABELS).map((label, i) => (
							<p key={label} className="truncate px-2 py-2 text-xs font-semibold text-graphite">
								{i < 5 ? label : label.slice(0, 3)}
							</p>
						))}
					</div>
					{monthGrid(month).map((week, w) => (
						<div
							key={week[0]}
							className="rise grid grid-cols-[repeat(5,minmax(0,1fr))_repeat(2,minmax(0,0.45fr))] border-b border-rule last:border-b-0"
							style={step(w)}
						>
							{week.map((date) => (
								<Day
									key={date}
									date={date}
									inMonth={date.startsWith(month)}
									today={today}
									holiday={holidays.get(date)}
									entries={byDate.get(date) ?? []}
									share={load(byDate.get(date) ?? []) / max}
									minutes={load(byDate.get(date) ?? [])}
									onOpen={onOpen}
								/>
							))}
						</div>
					))}
				</div>
			</div>
			<DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2,0.8,0.2,1)" }}>
				{dragging && (
					<span className="inline-block rotate-2 rounded-sm border border-brand bg-paper-raised px-2 py-1 font-mono text-xs font-semibold shadow-(--shadow-float)">
						{dragging.asset.code}
					</span>
				)}
			</DragOverlay>
		</DndContext>
	);
}

function Day({
	date,
	inMonth,
	today,
	holiday,
	entries,
	share,
	minutes,
	onOpen,
}: {
	date: string;
	inMonth: boolean;
	today: string;
	holiday: string | undefined;
	entries: readonly Entry[];
	share: number;
	minutes: number;
	onOpen: (entry: Entry) => void;
}) {
	const closed = !inMonth || date < today;
	const { setNodeRef, isOver } = useDroppable({ id: date, disabled: closed });
	const off = isoWeekday(date) > 5 || Boolean(holiday);
	return (
		<section
			ref={setNodeRef}
			aria-label={`${formatIsoDay(date)}${holiday ? `, festivo: ${holiday}` : ""}`}
			className={cx(
				"flex min-h-28 min-w-0 flex-col gap-2 border-r border-rule p-2 transition-[background-color,box-shadow] duration-(--duration-quick) last:border-r-0",
				!inMonth && "bg-paper-sunk/50",
				inMonth && off && "bg-paper-sunk/70",
				isOver && "bg-highlight shadow-[inset_0_0_0_2px_var(--color-brand)]",
			)}
		>
			{inMonth && (
				<>
					<header className="flex items-start justify-between gap-1">
						<span
							className={cx(
								"font-mono text-sm font-semibold",
								date === today && "rounded-sm bg-brand px-1.5 text-on-brand",
							)}
						>
							{Number(date.slice(8))}
						</span>
						{entries.length > 0 && (
							<span className="text-2xs text-graphite tabular">
								{entries.length} · {hours(minutes)}
							</span>
						)}
					</header>
					{holiday && <p className="text-2xs leading-tight text-graphite">{holiday}</p>}
					{entries.length > 0 && (
						<>
							<div className="h-1 overflow-hidden rounded-full bg-paper-sunk" aria-hidden="true">
								<div
									className="grow-x h-full rounded-full bg-brand transition-[width] duration-300 ease-(--ease-settle)"
									style={{ width: `${share * 100}%` }}
								/>
							</div>
							<ul className="flex flex-wrap gap-1">
								{entries.map((e) => (
									<Chip key={e.asset.id} entry={e} onOpen={onOpen} />
								))}
							</ul>
						</>
					)}
				</>
			)}
		</section>
	);
}

function Chip({ entry, onOpen }: { entry: Entry; onOpen: (entry: Entry) => void }) {
	const { asset, state } = entry;
	const { label, Icon, chip } = ENTRY_STATES[state];
	const { listeners, setNodeRef, isDragging } = useDraggable({
		id: asset.id,
		disabled: state === "done",
	});
	return (
		<li className="max-w-full">
			<button
				ref={setNodeRef}
				type="button"
				{...listeners}
				onClick={() => onOpen(entry)}
				title={`${asset.name} · ${asset.unitName} · ${asset.floorName}`}
				aria-label={`${asset.code}, ${asset.unitName}, ${label.toLowerCase()}. Cambiar fecha`}
				className={cx(
					"inline-flex min-h-6 max-w-full items-center gap-1 rounded-sm border px-1.5 font-mono text-2xs font-semibold transition-[transform,opacity] hover:-translate-y-px",
					state === "done" ? "cursor-pointer" : "cursor-grab touch-none active:cursor-grabbing",
					chip,
					isDragging && "opacity-30",
				)}
			>
				<Icon aria-hidden="true" size={12} className="shrink-0" />
				<span className="truncate">{asset.code}</span>
			</button>
		</li>
	);
}
