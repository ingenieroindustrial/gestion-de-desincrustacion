import { z } from "zod";
import { isoDateSchema } from "../schemas/common.ts";
import { addDays } from "../schemas/work-orders.ts";
import { DAY_MAX_MINUTES } from "./day-limit.ts";
import { isoWeekday, monthRange } from "./days.ts";
import { groupKey, preferredDays } from "./rules.ts";

/**
 * Programación mensual automática (ADR 0027). Módulo puro: el navegador arma la propuesta,
 * la persona la ajusta y el servidor valida cada fecha al confirmar.
 *
 * Reglas: cada habitación y equipo entra una vez al mes; primero lo que quedó vencido,
 * después lo que lleva más tiempo sin visita. La carga se reparte por minutos entre los
 * días hábiles (lunes a viernes, sin festivos) y se prefiere agrupar por piso.
 * Los parámetros de cada activo (ADR 0033) fijan antes su semana, su día y su grupo.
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
	preferredWeek?: number | null;
	preferredWeekday?: number | null;
	/** Lo que comparte grupo queda el mismo día. */
	groupName?: string | null;
}

export interface MonthlyItem {
	assetId: string;
	date: string;
	/** La persona eligió esta fecha: nivelar la carga no la cambia. */
	byHand?: boolean;
}

export interface MonthlyInput {
	assets: readonly MonthlyAsset[];
	/** Días hábiles disponibles, en orden. */
	days: readonly string[];
	/** Minutos ya programados por día. */
	load?: Readonly<Record<string, number>>;
	/** Día que ya tiene cada grupo este mes, por `groupKey`. */
	groupDays?: Readonly<Record<string, string>>;
	/**
	 * Visitas de la propuesta sin guardar que pueden cambiar de día para nivelar. Sus minutos ya
	 * vienen en `load` y salen en el resultado con su fecha definitiva.
	 */
	movable?: readonly { asset: MonthlyAsset; date: string }[];
}

/** Lo que se programa junto: un activo suelto o un grupo completo. */
interface Block {
	lead: MonthlyAsset;
	assets: MonthlyAsset[];
	minutes: number;
	groupDay: string | undefined;
}

/** Cuántas prioridades siguientes se miran para agrupar el día por piso. */
const FLOOR_LOOKAHEAD = 30;

/** Diferencia entre dos días que ya se considera nivelada (ADR 0044). */
export const LEVEL_TOLERANCE_MINUTES = 30;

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

/** Arma los bloques en orden de prioridad; el grupo toma la del primero de los suyos. */
function toBlocks(
	assets: readonly MonthlyAsset[],
	groupDays: Readonly<Record<string, string>>,
): Block[] {
	const blocks: Block[] = [];
	const groups = new Map<string, Block>();
	for (const asset of [...assets].sort(byPriority)) {
		const key = groupKey(asset.groupName ?? null);
		const block = key === null ? undefined : groups.get(key);
		if (block) {
			block.assets.push(asset);
			block.minutes += asset.minutes;
			continue;
		}
		const created: Block = {
			lead: asset,
			assets: [asset],
			minutes: asset.minutes,
			groupDay: key === null ? undefined : groupDays[key],
		};
		blocks.push(created);
		if (key !== null) groups.set(key, created);
	}
	return blocks;
}

/** Un bloque ubicado que todavía puede cambiar de día. */
interface Placed {
	block: Block;
	date: string;
}

/**
 * Nivela la carga: pasa o intercambia bloques entre dos días mientras se lleven más de la
 * tolerancia. Cada paso acerca los dos días, así que siempre termina; prefiere el mismo piso y
 * no aplaza lo vencido.
 */
function levelDays(placed: Placed[], days: readonly string[], used: Record<string, number>): void {
	const of = (date: string) => used[date] ?? 0;
	for (;;) {
		const byDay = new Map<string, Placed[]>(days.map((d) => [d, []]));
		for (const p of placed) byDay.get(p.date)?.push(p);
		let best: { score: number; out: Placed; back: Placed | null; to: string } | null = null;
		for (const from of days)
			for (const to of days) {
				const gap = of(from) - of(to);
				if (gap <= LEVEL_TOLERANCE_MINUTES) continue;
				const there = byDay.get(to) ?? [];
				const floors = new Set(there.map((p) => p.block.lead.floorLevel));
				for (const out of byDay.get(from) ?? []) {
					if (out.block.lead.overdue && to > from) continue;
					const nearby = floors.has(out.block.lead.floorLevel) ? 1 : 0.5;
					for (const back of [null, ...there]) {
						const shift = out.block.minutes - (back?.block.minutes ?? 0);
						if (shift <= 0 || shift >= gap || of(to) + shift > DAY_MAX_MINUTES) continue;
						if (back?.block.lead.overdue && from > to) continue;
						const score = shift * (gap - shift) * nearby;
						if (!best || score > best.score) best = { score, out, back, to };
					}
				}
			}
		if (!best) return;
		const { out, back, to } = best;
		const from = out.date;
		const shift = out.block.minutes - (back?.block.minutes ?? 0);
		out.date = to;
		if (back) back.date = from;
		used[from] = of(from) - shift;
		used[to] = of(to) + shift;
	}
}

/**
 * Reparte los activos entre los días hábiles. Primero ubica lo que tiene día, semana o grupo
 * ya definido, en el día menos cargado que cumpla; con el resto completa la carga del mes y
 * al final nivela los días.
 * Ningún día pasa de 10 horas (ADR 0044): lo que no cabe queda por fuera de la propuesta.
 * Sin días disponibles no propone nada.
 */
export function proposeMonth({
	assets,
	days,
	load = {},
	groupDays = {},
	movable = [],
}: MonthlyInput): MonthlyItem[] {
	if (days.length === 0) return [];
	const fixed: Placed[] = [];
	const free: Placed[] = movable.map(({ asset, date }) => ({
		block: { lead: asset, assets: [asset], minutes: asset.minutes, groupDay: undefined },
		date,
	}));
	const used: Record<string, number> = Object.fromEntries(days.map((d) => [d, load[d] ?? 0]));
	const place = (block: Block, date: string, list = free) => {
		list.push({ block, date });
		used[date] = (used[date] ?? 0) + block.minutes;
	};
	const fits = (block: Block, date: string) => (used[date] ?? 0) + block.minutes <= DAY_MAX_MINUTES;
	const lightest = (options: readonly string[]) =>
		options.reduce((best, d) => ((used[d] ?? 0) < (used[best] ?? 0) ? d : best));
	const queue: Block[] = [];
	for (const block of toBlocks(assets, groupDays)) {
		if (block.groupDay && days.includes(block.groupDay)) {
			// El grupo va el mismo día: si allí no cabe, queda por fuera en vez de separarse.
			if (fits(block, block.groupDay)) place(block, block.groupDay, fixed);
			continue;
		}
		const wants = block.assets.find((a) => a.preferredWeek || a.preferredWeekday);
		if (!wants) {
			queue.push(block);
			continue;
		}
		const options = preferredDays(wants, days, isoWeekday).filter((d) => fits(block, d));
		// Con sus días preferidos llenos, va cualquier otro día con espacio.
		if (options.length > 0) place(block, lightest(options), fixed);
		else queue.push(block);
	}
	let pending =
		queue.reduce((sum, b) => sum + b.minutes, 0) + days.reduce((sum, d) => sum + (used[d] ?? 0), 0);
	days.forEach((date, i) => {
		const last = i === days.length - 1;
		const target = pending / (days.length - i);
		let floor: number | null = null;
		while (queue.length > 0) {
			const same: number =
				floor === null
					? -1
					: queue
							.slice(0, FLOOR_LOOKAHEAD)
							.findIndex((b) => b.lead.floorLevel === floor && fits(b, date));
			const index = same < 0 ? queue.findIndex((b) => fits(b, date)) : same;
			if (index < 0) break;
			const next = queue[index] as Block;
			// Se acepta si acerca el día a su cuota más de lo que la pasa.
			if (!last && (used[date] ?? 0) + next.minutes / 2 > target) break;
			queue.splice(index, 1);
			place(next, date);
			floor = next.lead.floorLevel;
		}
		pending -= used[date] ?? 0;
	});
	for (const block of queue) {
		const options = days.filter((d) => fits(block, d));
		if (options.length > 0) place(block, lightest(options));
	}
	levelDays(free, days, used);
	return [...fixed, ...free]
		.sort((a, b) => a.date.localeCompare(b.date))
		.flatMap(({ block, date }) => block.assets.map((a) => ({ assetId: a.id, date })));
}

export const monthSchema = z
	.string()
	.regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe tener el formato AAAA-MM.");

/** Tope de una confirmación: dos sedes como Kennedy caben de sobra. */
export const MONTHLY_MAX_ITEMS = 1000;

export const monthlyConfirmSchema = z
	.object({
		siteId: z.string({ error: "Elige la sede." }).min(1, "Elige la sede."),
		month: monthSchema,
		items: z
			.array(z.object({ assetId: z.string().min(1), date: isoDateSchema }))
			.min(1, "No hay nada por programar.")
			.max(MONTHLY_MAX_ITEMS, `Confirma máximo ${MONTHLY_MAX_ITEMS} a la vez.`),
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
