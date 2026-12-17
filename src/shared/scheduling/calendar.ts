import type { WorkOrderStatus } from "../work-order/states.ts";
import { minutesOfDay } from "../schemas/common.ts";
import { addDays } from "../schemas/work-orders.ts";
import { isoWeekday } from "./recurrence.ts";

/**
 * Calendario de la programación (§4.2): rejillas de mes, semana y día, densidad de
 * carga frente a la capacidad, carriles para órdenes que se cruzan y reglas para mover.
 * Módulo puro: lo usan la vista y las pruebas; el servidor vuelve a validar cada cambio.
 */

export type CalendarView = "month" | "week" | "day";

/** Rango máximo que pide el calendario de una vez: seis semanas de la vista de mes. */
export const CALENDAR_MAX_DAYS = 42;

/** Estados que todavía se pueden mover: la orden no ha empezado. */
export const MOVABLE_STATUSES: ReadonlySet<WorkOrderStatus> = new Set(["scheduled", "assigned"]);

export const canMove = (status: WorkOrderStatus) => MOVABLE_STATUSES.has(status);

/** Lunes de la semana de una fecha. */
export const weekStart = (date: string) => addDays(date, 1 - isoWeekday(date));

/** Los siete días (lunes a domingo) de la semana de una fecha. */
export function weekDates(date: string): string[] {
	const start = weekStart(date);
	return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Semanas completas (lunes a domingo) que cubren un mes AAAA-MM. */
export function monthGrid(month: string): string[][] {
	const first = `${month}-01`;
	const weeks: string[][] = [];
	for (let start = weekStart(first); start.slice(0, 7) <= month; start = addDays(start, 7)) {
		weeks.push(weekDates(start));
	}
	return weeks;
}

/** Rango de fechas que muestra cada vista alrededor de una fecha ancla. */
export function calendarRange(view: CalendarView, anchor: string): { from: string; to: string } {
	if (view === "day") return { from: anchor, to: anchor };
	if (view === "week") {
		const days = weekDates(anchor);
		return { from: days[0] ?? anchor, to: days[6] ?? anchor };
	}
	const weeks = monthGrid(anchor.slice(0, 7));
	return { from: weeks[0]?.[0] ?? anchor, to: weeks.at(-1)?.[6] ?? anchor };
}

/** Avanza o retrocede la fecha ancla un período de la vista. */
export function stepAnchor(view: CalendarView, anchor: string, dir: 1 | -1): string {
	if (view === "day") return addDays(anchor, dir);
	if (view === "week") return addDays(anchor, 7 * dir);
	const [y, m] = anchor.split("-").map(Number) as [number, number];
	const d = new Date(Date.UTC(y, m - 1 + dir, 1));
	return d.toISOString().slice(0, 10);
}

export type DensityLevel = "empty" | "low" | "medium" | "high" | "over";

export const DENSITY_LABELS: Record<DensityLevel, string> = {
	empty: "Sin órdenes",
	low: "Carga baja",
	medium: "Carga media",
	high: "Carga alta",
	over: "Sobrecarga",
};

/**
 * Nivel de carga de un día: minutos estándar programados frente a la capacidad de las
 * cuadrillas. Sin capacidad (sin turno) cualquier orden es sobrecarga.
 */
export function densityLevel(minutes: number, capacity: number): DensityLevel {
	if (minutes <= 0) return "empty";
	if (capacity <= 0 || minutes > capacity) return "over";
	const ratio = minutes / capacity;
	if (ratio > 0.85) return "high";
	if (ratio > 0.5) return "medium";
	return "low";
}

/** Hora HH:MM de unos minutos desde la medianoche. */
export function hhmmOf(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Redondea minutos al paso más cercano (15 min por defecto). */
export const snapMinutes = (minutes: number, step = 15) => Math.round(minutes / step) * step;

/**
 * Desplaza una ventana HH:MM conservando su duración. Devuelve `null` si la ventana
 * saldría del día: una orden no cruza la medianoche.
 */
export function shiftWindow(
	start: string,
	end: string,
	deltaMinutes: number,
	step = 15,
): { start: string; end: string } | null {
	const delta = snapMinutes(deltaMinutes, step);
	const s = minutesOfDay(start) + delta;
	const e = minutesOfDay(end) + delta;
	if (s < 0 || e > 24 * 60 - 1) return null;
	return { start: hhmmOf(s), end: hhmmOf(e) };
}

/** Mueve una ventana para que empiece a una hora dada, con la misma duración. */
export function windowStartingAt(
	start: string,
	end: string,
	newStart: string,
): { start: string; end: string } | null {
	return shiftWindow(start, end, minutesOfDay(newStart) - minutesOfDay(start), 1);
}

export interface Span {
	id: string;
	start: number;
	end: number;
}

/**
 * Reparte en carriles las órdenes que se cruzan en el tiempo (vista de día y línea de
 * tiempo): cada orden toma el primer carril libre; `lanes` es el ancho del grupo.
 */
export function layoutLanes(spans: Span[]): Map<string, { lane: number; lanes: number }> {
	const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
	const out = new Map<string, { lane: number; lanes: number }>();
	let group: { id: string; lane: number }[] = [];
	let laneEnds: number[] = [];
	let groupEnd = -1;
	const flush = () => {
		for (const g of group) out.set(g.id, { lane: g.lane, lanes: laneEnds.length });
		group = [];
		laneEnds = [];
	};
	for (const s of sorted) {
		if (s.start >= groupEnd) flush();
		let lane = laneEnds.findIndex((end) => end <= s.start);
		if (lane === -1) {
			lane = laneEnds.length;
			laneEnds.push(s.end);
		} else laneEnds[lane] = s.end;
		group.push({ id: s.id, lane });
		groupEnd = Math.max(groupEnd, s.end);
	}
	flush();
	return out;
}

/**
 * Horas que muestra la línea de tiempo: el turno por defecto (06:00 a 20:00) ampliado
 * a horas completas para que quepan todas las órdenes del día.
 */
export function timelineHours(
	spans: { start: number; end: number }[],
	fallback: [number, number] = [6, 20],
): [number, number] {
	let [from, to] = fallback;
	for (const s of spans) {
		from = Math.min(from, Math.floor(s.start / 60));
		to = Math.max(to, Math.ceil(s.end / 60));
	}
	return [Math.max(0, from), Math.min(24, to)];
}

export interface CrewDayOrder {
	id: string;
	/** Ventana permitida, en minutos desde la medianoche. */
	start: number;
	end: number;
	/** Tiempo estándar del tipo de activo. */
	minutes: number;
	priority: number;
	code: string;
}

export interface CrewDaySlot {
	start: number;
	end: number;
	/** La ejecución estimada termina después de la ventana permitida. */
	late: boolean;
}

/**
 * Estima la jornada de una cuadrilla: atiende las órdenes una tras otra, por inicio de
 * ventana, prioridad y código, sin empezar antes de la ventana de cada una. Es una
 * estimación para ver la carga, no una regla: el operario ejecuta en el orden que decida.
 */
export function sequenceCrewDay(orders: CrewDayOrder[]): Map<string, CrewDaySlot> {
	const sorted = [...orders].sort(
		(a, b) => a.start - b.start || a.priority - b.priority || a.code.localeCompare(b.code),
	);
	const out = new Map<string, CrewDaySlot>();
	let cursor = 0;
	for (const o of sorted) {
		const start = Math.max(o.start, cursor);
		const end = start + Math.max(o.minutes, 1);
		out.set(o.id, { start, end, late: end > o.end });
		cursor = end;
	}
	return out;
}

/**
 * Cambia el inicio de la ventana («no empezar antes de»). El fin se conserva y solo se
 * corre si no alcanzaría el tiempo estándar. `null` si no cabe en el día.
 */
export function moveWindowStart(
	start: string,
	end: string,
	deltaMinutes: number,
	minutes: number,
	step = 15,
): { start: string; end: string } | null {
	const s = minutesOfDay(start) + snapMinutes(deltaMinutes, step);
	const e = Math.max(minutesOfDay(end), s + minutes);
	if (s < 0 || e > 24 * 60 - 1) return null;
	return { start: hhmmOf(s), end: hhmmOf(e) };
}
