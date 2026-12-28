import { addDays } from "../schemas/work-orders.ts";
import { CYCLE_MAX_DAYS, type CycleDates, cyclePace, workingDaysBetween } from "./cycle.ts";

/**
 * El ciclo día por día (ADR 0049). Muestra lo que ya se realizó y cuántas áreas al día harían
 * falta para terminar a tiempo; nunca le asigna un día a un área (ADR 0046).
 */

export type CycleDayStatus =
	/** Fuera de las fechas del ciclo. */
	| "out"
	/** Fin de semana o festivo. */
	| "rest"
	| "met"
	/** Día hábil que pasó sin llegar a la meta. */
	| "below"
	/** Hoy, mientras no se cumpla la meta. */
	| "today"
	| "planned"
	/** Día hábil que sobra si se mantiene el ritmo. */
	| "free";

export interface CycleDay {
	date: string;
	status: CycleDayStatus;
	/** Todo lo realizado ese día, con las órdenes puntuales. */
	done: number;
	/** Áreas del ciclo que faltarían ese día al ritmo necesario. */
	planned: number;
}

export interface CycleCalendarInput {
	cycle: CycleDates;
	/** Áreas del ciclo y cuántas ya se realizaron. */
	total: number;
	done: number;
	goal: number;
	today: string;
	holidays: ReadonlySet<string>;
	/** Lo realizado por fecha: todo (`n`) y solo lo del ciclo (`inCycle`). */
	doneByDay: ReadonlyMap<string, { n: number; inCycle: number }>;
}

export interface CycleCalendar {
	day: (date: string) => CycleDay;
	/** Áreas que ya deberían estar listas si se reparten parejo entre los días hábiles. */
	expected: number;
	/** Áreas del ciclo por día hábil transcurrido; `null` si aún no hay con qué calcularlo. */
	average: number | null;
	/** Día en que terminaría a ese promedio; `null` si no se puede estimar o ya terminó. */
	forecast: string | null;
}

export function cycleCalendar(input: CycleCalendarInput): CycleCalendar {
	const { cycle, total, done, goal, today, holidays, doneByDay } = input;
	const doneToday = doneByDay.get(today)?.inCycle ?? 0;
	const { perDay, remaining } = cyclePace({ ...input, doneToday });
	const working = workingDaysBetween(cycle.startsOn, cycle.endsOn, holidays);
	const isWorking = new Set(working);

	const planned = new Map<string, number>();
	let left = remaining;
	for (const date of working) {
		if (date < today || left <= 0) continue;
		const quota = Math.min(left, Math.max(0, (perDay ?? 0) - (date === today ? doneToday : 0)));
		planned.set(date, quota);
		left -= quota;
	}

	const past = working.filter((d) => d < today);
	const expected = working.length ? Math.round((total * past.length) / working.length) : 0;
	/** Hoy cuenta en el promedio solo si ya se hizo algo. */
	const countsToday = isWorking.has(today) && doneToday > 0;
	const elapsed = past.length + (countsToday ? 1 : 0);
	const average = elapsed > 0 ? done / elapsed : null;

	return {
		day: (date) => {
			const n = doneByDay.get(date)?.n ?? 0;
			const quota = planned.get(date) ?? 0;
			const status: CycleDayStatus =
				date < cycle.startsOn || date > cycle.endsOn
					? "out"
					: n >= goal
						? "met"
						: !isWorking.has(date)
							? "rest"
							: date < today
								? "below"
								: date === today
									? "today"
									: quota > 0
										? "planned"
										: "free";
			return { date, status, done: n, planned: quota };
		},
		expected,
		average,
		forecast:
			average && remaining > 0
				? forecastDay(countsToday ? addDays(today, 1) : today, remaining / average, holidays)
				: null,
	};
}

/** Día hábil en que se completan `days` días de trabajo desde `from`. */
function forecastDay(from: string, days: number, holidays: ReadonlySet<string>): string | null {
	const ahead = workingDaysBetween(from, addDays(from, CYCLE_MAX_DAYS), holidays);
	return ahead[Math.ceil(days) - 1] ?? null;
}
