import { z } from "zod";
import { isoDateSchema } from "../schemas/common.ts";
import { addDays } from "../schemas/work-orders.ts";
import { isoWeekday, monthRange } from "./days.ts";

/**
 * Programación mensual automática (ADR 0027). Módulo puro: el navegador arma la propuesta,
 * la persona la ajusta y el servidor valida cada fecha al confirmar.
 *
 * Reglas: cada habitación y equipo entra una vez al mes; primero lo que quedó vencido,
 * después lo que lleva más tiempo sin visita. La carga se reparte por minutos entre los
 * días hábiles (lunes a viernes, sin festivos) y se prefiere agrupar por piso.
 */

export interface MonthlyAsset {
	id: string;
	code: string;
	floorLevel: number;
	minutes: number;
	/** Última visita (AAAA-MM-DD), del histórico o de órdenes realizadas. */
	lastVisit: string | null;
	/** Tiene una orden vencida de un mes anterior: pasa a este mes con prioridad. */
	overdue: boolean;
}

export interface MonthlyItem {
	assetId: string;
	date: string;
}

export interface MonthlyInput {
	assets: readonly MonthlyAsset[];
	/** Días hábiles disponibles, en orden. */
	days: readonly string[];
	/** Minutos ya programados por día. */
	load?: Readonly<Record<string, number>>;
}

/** Cuántas prioridades siguientes se miran para agrupar el día por piso. */
const FLOOR_LOOKAHEAD = 30;

/** Días hábiles del mes (lunes a viernes, sin festivos) desde hoy en adelante. */
export function workingDays(
	month: string,
	today: string,
	holidays: ReadonlySet<string> = new Set(),
): string[] {
	const { from, to } = monthRange(month);
	const out: string[] = [];
	for (let d = from < today ? today : from; d <= to; d = addDays(d, 1))
		if (isoWeekday(d) <= 5 && !holidays.has(d)) out.push(d);
	return out;
}

/** Orden de atención: vencidas, sin visita registrada, visita más antigua y código. */
export function byPriority(a: MonthlyAsset, b: MonthlyAsset): number {
	return (
		Number(b.overdue) - Number(a.overdue) ||
		(a.lastVisit ?? "").localeCompare(b.lastVisit ?? "") ||
		a.code.localeCompare(b.code, "es", { numeric: true })
	);
}

/** Reparte los activos entre los días hábiles. Sin días disponibles no propone nada. */
export function proposeMonth({ assets, days, load = {} }: MonthlyInput): MonthlyItem[] {
	const queue = [...assets].sort(byPriority);
	const out: MonthlyItem[] = [];
	let pending =
		queue.reduce((sum, a) => sum + a.minutes, 0) + days.reduce((sum, d) => sum + (load[d] ?? 0), 0);
	days.forEach((date, i) => {
		const last = i === days.length - 1;
		const target = pending / (days.length - i);
		let used = load[date] ?? 0;
		let floor: number | null = null;
		while (queue.length > 0) {
			const same: number =
				floor === null
					? 0
					: queue.slice(0, FLOOR_LOOKAHEAD).findIndex((a) => a.floorLevel === floor);
			const index = same < 0 ? 0 : same;
			const next = queue[index] as MonthlyAsset;
			// Se acepta si acerca el día a su cuota más de lo que la pasa.
			if (!last && used + next.minutes / 2 > target) break;
			queue.splice(index, 1);
			out.push({ assetId: next.id, date });
			used += next.minutes;
			floor = next.floorLevel;
		}
		pending -= used;
	});
	return out;
}

export const monthSchema = z
	.string()
	.regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe tener el formato AAAA-MM.");

/** Tope de una confirmación: dos sedes como Kennedy caben de sobra. */
export const MONTHLY_MAX_ITEMS = 1000;

export const monthlyConfirmSchema = z
	.object({
		siteId: z.string({ error: "Elija la sede." }).min(1, "Elija la sede."),
		month: monthSchema,
		items: z
			.array(z.object({ assetId: z.string().min(1), date: isoDateSchema }))
			.min(1, "No hay nada por programar.")
			.max(MONTHLY_MAX_ITEMS, `Confirme máximo ${MONTHLY_MAX_ITEMS} a la vez.`),
	})
	.refine((v) => v.items.every((i) => i.date.startsWith(v.month)), {
		message: "Todas las fechas deben ser del mes elegido.",
		path: ["items"],
	})
	.refine((v) => new Set(v.items.map((i) => i.assetId)).size === v.items.length, {
		message: "Hay una habitación o un equipo repetido.",
		path: ["items"],
	});
export type MonthlyConfirm = z.infer<typeof monthlyConfirmSchema>;

/** Mes que se propone al abrir la programación: desde el día 20, el siguiente. */
export function defaultMonth(today: string): string {
	const month = today.slice(0, 7);
	return Number(today.slice(8)) >= 20 ? stepMonth(month, 1) : month;
}

export function stepMonth(month: string, delta: number): string {
	const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + delta, 1));
	return d.toISOString().slice(0, 7);
}
