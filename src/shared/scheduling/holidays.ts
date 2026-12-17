import { getHolidaysByYear } from "colombian-holidays/getHolidaysByYear";

/**
 * Festivos de Colombia (§4.2): Ley Emiliani y Semana Santa, calculados con la librería
 * `colombian-holidays`, más los ajustes que guarda el Administrador en `holidays`.
 */

export interface HolidayOverride {
	date: string;
	name: string;
	kind: "added" | "disabled";
}

export interface Holiday {
	date: string;
	name: string;
	source: "calculated" | "added";
	/** Un festivo calculado que el Administrador desactivó: se programa ese día. */
	disabled: boolean;
}

/** Festivos de un año con los ajustes aplicados, ordenados por fecha. */
export function holidaysForYear(
	year: number,
	overrides: readonly HolidayOverride[] = [],
): Holiday[] {
	const byDate = new Map<string, Holiday>();
	for (const h of getHolidaysByYear(year))
		byDate.set(h.celebrationDate, {
			date: h.celebrationDate,
			name: h.name,
			source: "calculated",
			disabled: false,
		});
	for (const o of overrides) {
		if (!o.date.startsWith(`${year}-`)) continue;
		const current = byDate.get(o.date);
		if (o.kind === "disabled") {
			if (current) current.disabled = true;
		} else if (!current) {
			byDate.set(o.date, { date: o.date, name: o.name, source: "added", disabled: false });
		} else {
			current.disabled = false;
		}
	}
	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Fechas festivas vigentes (sin las desactivadas) entre dos fechas, inclusive. */
export function holidayDates(
	from: string,
	to: string,
	overrides: readonly HolidayOverride[] = [],
): Set<string> {
	const out = new Set<string>();
	const first = Number(from.slice(0, 4));
	const last = Number(to.slice(0, 4));
	for (let y = first; y <= last; y++)
		for (const h of holidaysForYear(y, overrides))
			if (!h.disabled && h.date >= from && h.date <= to) out.add(h.date);
	return out;
}
