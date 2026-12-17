import { Fragment } from "react";
import { formatIsoDay, formatTime } from "../../../../shared/format.ts";
import {
	type ExportOrder,
	roundSheets,
	sortForExport,
} from "../../../../shared/export/schedule.ts";
import { weekDates } from "../../../../shared/scheduling/calendar.ts";
import { WORK_ORDER_KIND_LABELS } from "../../../../shared/schemas/scheduling.ts";
import { PRIORITY_LABELS, addDays } from "../../../../shared/schemas/work-orders.ts";
import { WORK_ORDER_STATUS_LABELS } from "../../../../shared/work-order/states.ts";
import { cx } from "../../../ui/cx.ts";

/**
 * Vistas imprimibles de la programación (§4.8). Se ven en pantalla como vista
 * previa y se imprimen en A4 horizontal; «Guardar como PDF» del navegador da el PDF.
 * Tinta sobre blanco, líneas de 1 px y tamaños legibles en papel.
 */

export type PrintView = "list" | "calendar" | "round";

const WEEKDAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const WEEKDAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function weekdayOf(date: string): string {
	const day = new Date(`${date}T12:00:00Z`).getUTCDay();
	return WEEKDAY_NAMES[(day + 6) % 7] ?? "";
}

export const longDay = (date: string) => `${weekdayOf(date)} ${formatIsoDay(date)}`;

const timeRange = (o: ExportOrder) => `${formatTime(o.windowStart)}–${formatTime(o.windowEnd)}`;

interface ViewProps {
	orders: readonly ExportOrder[];
	title: string;
	subtitle: string;
	siteNames: ReadonlyMap<string, string>;
	from: string;
	to: string;
}

function SheetHeader({ title, subtitle }: { title: string; subtitle: string }) {
	return (
		<header className="mb-3 flex items-baseline justify-between gap-4 border-b border-ink pb-1.5">
			<h2 className="text-base font-semibold text-ink">{title}</h2>
			<p className="text-xs text-graphite">{subtitle}</p>
		</header>
	);
}

const th = "border-b border-ink px-1.5 py-1 text-left align-bottom text-[11px] font-semibold";
const td = "border-b border-rule px-1.5 py-0.5 align-top text-[11px] leading-snug";

export function ListView({ orders, title, subtitle }: ViewProps) {
	const byDay = new Map<string, ExportOrder[]>();
	for (const o of sortForExport(orders)) {
		const list = byDay.get(o.scheduledDate) ?? [];
		list.push(o);
		byDay.set(o.scheduledDate, list);
	}
	return (
		<article className="print-sheet">
			<SheetHeader title={title} subtitle={subtitle} />
			<table className="w-full border-collapse tabular-nums">
				<thead>
					<tr>
						<th className={th}>Hora</th>
						<th className={th}>Servicio</th>
						<th className={th}>Activo</th>
						<th className={th}>Tipo</th>
						<th className={th}>Prioridad</th>
						<th className={th}>Estado</th>
						<th className={th}>Cuadrilla</th>
						<th className={th}>Operario</th>
						<th className={th}>Orden</th>
					</tr>
				</thead>
				{[...byDay.entries()].map(([date, list]) => (
					<tbody key={date}>
						<tr className="break-after-avoid">
							<th
								colSpan={9}
								scope="colgroup"
								className="bg-paper-sunk px-1.5 pt-2 pb-1 text-left text-xs font-semibold first-letter:uppercase print:bg-transparent"
							>
								{longDay(date)} · {list.length} {list.length === 1 ? "orden" : "órdenes"}
							</th>
						</tr>
						{list.map((o) => (
							<tr key={o.id}>
								<td className={cx(td, "whitespace-nowrap font-mono")}>{timeRange(o)}</td>
								<td className={td}>{o.unitName}</td>
								<td className={td}>
									<span className="font-mono">{o.assetCode}</span> · {o.assetName}
								</td>
								<td className={td}>{WORK_ORDER_KIND_LABELS[o.kind]}</td>
								<td className={td}>{PRIORITY_LABELS[o.priority]}</td>
								<td className={td}>{WORK_ORDER_STATUS_LABELS[o.status]}</td>
								<td className={td}>{o.crewName ?? "Sin asignar"}</td>
								<td className={td}>{o.assigneeName ?? "—"}</td>
								<td className={cx(td, "whitespace-nowrap font-mono")}>{o.code}</td>
							</tr>
						))}
					</tbody>
				))}
			</table>
		</article>
	);
}

/** Una página por semana: siete columnas con las órdenes de cada día agrupadas por servicio. */
export function CalendarView({ orders, title, subtitle, from, to }: ViewProps) {
	const byDay = new Map<string, Map<string, ExportOrder[]>>();
	for (const o of sortForExport(orders)) {
		const units = byDay.get(o.scheduledDate) ?? new Map<string, ExportOrder[]>();
		const list = units.get(o.unitName) ?? [];
		list.push(o);
		units.set(o.unitName, list);
		byDay.set(o.scheduledDate, units);
	}
	const weeks: string[][] = [];
	for (let day = weekDates(from)[0] as string; day <= to; day = addDays(day, 7)) {
		weeks.push(weekDates(day));
	}
	return (
		<>
			{weeks.map((week) => (
				<article key={week[0]} className="print-sheet">
					<SheetHeader
						title={`${title} · semana del ${formatIsoDay(week[0] as string)}`}
						subtitle={subtitle}
					/>
					<table className="w-full table-fixed border-collapse tabular-nums">
						<thead>
							<tr>
								{week.map((date, i) => (
									<th key={date} className={cx(th, "border-x border-rule")}>
										{WEEKDAY_SHORT[i]} {formatIsoDay(date).slice(0, 5)}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							<tr>
								{week.map((date) => {
									const units = byDay.get(date);
									const outside = date < from || date > to;
									const count = units ? [...units.values()].reduce((n, l) => n + l.length, 0) : 0;
									return (
										<td
											key={date}
											className={cx(
												"border-x border-b border-rule px-1 py-1 align-top text-[10px] leading-tight",
												outside && "bg-paper-sunk text-graphite print:bg-transparent",
											)}
										>
											{outside ? (
												<span className="sr-only">Fuera del rango</span>
											) : count === 0 ? (
												<span className="text-graphite">Sin órdenes</span>
											) : (
												<>
													<p className="mb-1 font-semibold">
														{count} {count === 1 ? "orden" : "órdenes"}
													</p>
													{[...(units?.entries() ?? [])].map(([unit, list]) => (
														<div key={unit} className="mb-1.5 break-inside-avoid">
															<p className="font-semibold">{unit}</p>
															<ul>
																{list.map((o) => (
																	<li key={o.id} className="font-mono">
																		{formatTime(o.windowStart)} {o.assetCode}
																		{o.priority === 1 ? " · Alta" : ""}
																	</li>
																))}
															</ul>
														</div>
													))}
												</>
											)}
										</td>
									);
								})}
							</tr>
						</tbody>
					</table>
				</article>
			))}
		</>
	);
}

/**
 * Hoja de ronda por servicio: el recorrido del día en orden, con columnas en blanco
 * para anotar a mano. No reemplaza el registro en la app.
 */
export function RoundView({ orders, siteNames }: ViewProps) {
	const days = roundSheets(orders);
	return (
		<>
			{days.map((day) =>
				day.units.map((unit) => {
					const crews = [...new Set(unit.orders.map((o) => o.crewName ?? "Sin asignar"))];
					return (
						<article key={`${day.date}-${unit.siteId}-${unit.unitName}`} className="print-sheet">
							<SheetHeader
								title={`Ronda · ${unit.unitName}`}
								subtitle={`${siteNames.get(unit.siteId) ?? ""} · ${longDay(day.date)}`}
							/>
							<p className="mb-2 text-[11px] text-graphite">
								Cuadrilla: {crews.join(", ")} · {unit.orders.length}{" "}
								{unit.orders.length === 1 ? "activo" : "activos"}
							</p>
							<table className="w-full border-collapse tabular-nums">
								<thead>
									<tr>
										<th className={cx(th, "w-6")}>#</th>
										<th className={th}>Ventana</th>
										<th className={th}>Activo</th>
										<th className={th}>Tipo</th>
										<th className={th}>Prioridad</th>
										<th className={th}>Operario</th>
										<th className={cx(th, "w-16")}>Inicio</th>
										<th className={cx(th, "w-16")}>Fin</th>
										<th className={cx(th, "w-1/4")}>Observaciones</th>
									</tr>
								</thead>
								<tbody>
									{unit.orders.map((o, i) => (
										<tr key={o.id} className="h-8 break-inside-avoid">
											<td className={cx(td, "font-mono")}>{i + 1}</td>
											<td className={cx(td, "whitespace-nowrap font-mono")}>{timeRange(o)}</td>
											<td className={td}>
												<span className="font-mono">{o.assetCode}</span> · {o.assetName}
												{o.notes && <span className="block text-graphite">{o.notes}</span>}
											</td>
											<td className={td}>{WORK_ORDER_KIND_LABELS[o.kind]}</td>
											<td className={td}>{PRIORITY_LABELS[o.priority]}</td>
											<td className={td}>{o.assigneeName ?? "—"}</td>
											<td className={cx(td, "border-l")} />
											<td className={cx(td, "border-l")} />
											<td className={cx(td, "border-l")} />
										</tr>
									))}
								</tbody>
							</table>
						</article>
					);
				}),
			)}
		</>
	);
}

export function PrintViewOf(props: ViewProps & { view: PrintView }) {
	const { view, ...rest } = props;
	return (
		<Fragment>
			{view === "list" && <ListView {...rest} />}
			{view === "calendar" && <CalendarView {...rest} />}
			{view === "round" && <RoundView {...rest} />}
		</Fragment>
	);
}
