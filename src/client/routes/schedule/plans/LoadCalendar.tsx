import { WarningIcon } from "@phosphor-icons/react";
import { formatInteger, formatIsoDay, formatMonth } from "../../../../shared/format.ts";
import { addDays } from "../../../../shared/schemas/work-orders.ts";
import type { DayLoad } from "../../../../shared/scheduling/plan.ts";
import { isoWeekday, WEEKDAY_LABELS } from "../../../../shared/scheduling/recurrence.ts";
import { cx } from "../../../ui/cx.ts";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function ratioOf(d: DayLoad) {
	if (d.capacity === 0) return d.minutes > 0 ? 1 : 0;
	return Math.min(d.minutes / d.capacity, 1);
}

/** Texto del estado de un día: nunca se comunica solo con color (§5.6). */
function dayNote(d: DayLoad, holiday: boolean): string | null {
	if (d.overloaded) return d.capacity === 0 ? "Sin turno" : "Sobrecarga";
	if (holiday) return "Festivo";
	return null;
}

/**
 * Densidad de carga por día frente a la capacidad de las cuadrillas (§4.2, paso 4).
 * En escritorio, un mes por tabla; en teléfono, una lista de los días con órdenes.
 */
export function LoadCalendar({
	days,
	holidays,
}: {
	days: DayLoad[];
	holidays: ReadonlySet<string>;
}) {
	const months = new Map<string, DayLoad[]>();
	for (const d of days) {
		const key = d.date.slice(0, 7);
		months.set(key, [...(months.get(key) ?? []), d]);
	}
	const busy = days.filter((d) => d.plannedOrders > 0 || d.overloaded);
	return (
		<>
			<div className="hidden flex-col gap-6 md:flex">
				{[...months.entries()].map(([month, list]) => (
					<MonthTable key={month} month={month} days={list} holidays={holidays} />
				))}
			</div>
			<ul className="flex flex-col divide-y divide-rule border-y border-rule md:hidden">
				{busy.length === 0 && (
					<li className="py-3 text-sm text-graphite">No hay órdenes en el período.</li>
				)}
				{busy.map((d) => {
					const note = dayNote(d, holidays.has(d.date));
					return (
						<li key={d.date} className="flex items-center justify-between gap-3 py-2.5">
							<div className="flex flex-col">
								<span className="font-semibold tabular-nums">
									{WEEKDAY_LABELS[isoWeekday(d.date)]} {formatIsoDay(d.date)}
								</span>
								<span className="text-sm text-graphite tabular-nums">
									{formatInteger(d.plannedOrders)} {d.plannedOrders === 1 ? "orden" : "órdenes"} ·{" "}
									{formatInteger(d.minutes)} de {formatInteger(d.capacity)} min
								</span>
							</div>
							{note && <DayFlag note={note} overloaded={d.overloaded} />}
						</li>
					);
				})}
			</ul>
		</>
	);
}

function DayFlag({ note, overloaded }: { note: string; overloaded: boolean }) {
	return (
		<span
			className={cx(
				"inline-flex items-center gap-1 text-xs font-semibold",
				overloaded ? "text-fail" : "text-graphite",
			)}
		>
			{overloaded && <WarningIcon aria-hidden="true" size={14} weight="fill" />}
			{note}
		</span>
	);
}

function MonthTable({
	month,
	days,
	holidays,
}: {
	month: string;
	days: DayLoad[];
	holidays: ReadonlySet<string>;
}) {
	const first = days[0];
	if (!first) return null;
	const byDate = new Map(days.map((d) => [d.date, d]));
	const start = addDays(first.date, 1 - isoWeekday(first.date));
	const last = days.at(-1)?.date ?? first.date;
	const weeks: string[][] = [];
	for (let d = start; d <= last; d = addDays(d, 7))
		weeks.push(WEEKDAYS.map((_, i) => addDays(d, i)));
	return (
		<table className="w-full table-fixed border-collapse text-sm">
			<caption className="mb-2 text-left text-base font-semibold first-letter:uppercase">
				{formatMonth(month)}
			</caption>
			<thead>
				<tr>
					{WEEKDAYS.map((w) => (
						<th
							key={w}
							scope="col"
							className="pb-1.5 text-left text-xs font-semibold text-graphite"
						>
							<abbr title={WEEKDAY_LABELS[w]} className="no-underline">
								{WEEKDAY_LABELS[w].slice(0, 3)}
							</abbr>
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{weeks.map((week) => (
					<tr key={week[0]}>
						{week.map((date) => {
							const d = byDate.get(date);
							if (!d) return <td key={date} className="h-20 border border-rule bg-paper-sunk/60" />;
							const note = dayNote(d, holidays.has(date));
							const ratio = ratioOf(d);
							return (
								<td
									key={date}
									className={cx(
										"h-20 border border-rule p-1.5 align-top",
										d.overloaded && "bg-fail/5",
									)}
								>
									<div className="flex h-full flex-col justify-between gap-1">
										<div className="flex items-start justify-between gap-1">
											<span className="font-mono text-xs text-graphite tabular-nums">
												<span className="sr-only">{formatIsoDay(date)}</span>
												<span aria-hidden="true">{Number(date.slice(8))}</span>
											</span>
											{note && <DayFlag note={note} overloaded={d.overloaded} />}
										</div>
										{d.plannedOrders > 0 ? (
											<span className="font-semibold tabular-nums">
												{formatInteger(d.plannedOrders)} OD
											</span>
										) : (
											<span className="text-xs text-graphite">—</span>
										)}
										<span className="flex flex-col gap-0.5">
											<span className="sr-only">
												{formatInteger(d.minutes)} de {formatInteger(d.capacity)} minutos
											</span>
											<span
												aria-hidden="true"
												className="block h-1 w-full overflow-hidden rounded-full bg-paper-sunk"
											>
												<span
													className={cx(
														"block h-full",
														d.overloaded ? "bg-fail" : ratio > 0.85 ? "bg-caution" : "bg-brand",
													)}
													style={{ width: `${Math.round(ratio * 100)}%` }}
												/>
											</span>
										</span>
									</div>
								</td>
							);
						})}
					</tr>
				))}
			</tbody>
		</table>
	);
}
