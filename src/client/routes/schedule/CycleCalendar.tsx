import {
	CheckCircleIcon,
	CircleDashedIcon,
	CircleHalfIcon,
	FlagIcon,
	PlusIcon,
	SirenIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import {
	type CycleCalendar as Calendar,
	type CycleDay,
	cycleCalendar,
} from "../../../shared/scheduling/calendar.ts";
import { isoWeekday, WEEKDAY_LABELS, weeksBetween } from "../../../shared/scheduling/days.ts";
import { WORK_ORDER_KIND_LABELS } from "../../../shared/schemas/scheduling.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { step } from "../../ui/motion.tsx";
import { RoundBadge } from "../../ui/RoundBadge.tsx";
import type { CalendarData, CalendarVisit, DatedOrder } from "./api.ts";
import { areaCount } from "./cycle-text.ts";

/** Fichas que caben en un día; las demás se ven al abrirlo. */
const CHIPS = 3;

interface Model {
	data: CalendarData;
	cycle: NonNullable<CalendarData["cycle"]>;
	calendar: Calendar;
	holidays: ReadonlySet<string>;
	visits: ReadonlyMap<string, CalendarVisit[]>;
	dated: ReadonlyMap<string, DatedOrder[]>;
}

function byDate<T extends { date: string }>(list: readonly T[]) {
	const map = new Map<string, T[]>();
	for (const item of list) {
		const day = map.get(item.date);
		if (day) day.push(item);
		else map.set(item.date, [item]);
	}
	return map;
}

/** Une lo que trae la API con el cálculo del ciclo; nulo si la sede no tiene ciclo. */
export function calendarModel(data: CalendarData): Model | null {
	const { cycle, goal, today } = data;
	if (!cycle) return null;
	const visits = byDate(data.visits);
	const holidays = new Set(data.holidays);
	return {
		data,
		cycle,
		holidays,
		visits,
		dated: byDate(data.dated),
		calendar: cycleCalendar({
			cycle,
			total: cycle.total,
			done: cycle.done,
			goal,
			today,
			holidays,
			doneByDay: new Map(
				[...visits].map(([date, list]) => [
					date,
					{ n: list.length, inCycle: list.filter((v) => v.inCycle).length },
				]),
			),
		}),
	};
}

const useModel = (data: CalendarData) => useMemo(() => calendarModel(data), [data]);

const visitCount = (n: number) => `${formatInteger(n)} ${n === 1 ? "realizada" : "realizadas"}`;
const plannedCount = (n: number) => `${formatInteger(n)} ${n === 1 ? "prevista" : "previstas"}`;

/** Lo que dice un día en una frase: para el lector de pantalla y el encabezado del detalle. */
function dayText({ data, cycle, holidays }: Model, day: CycleDay, dated: number): string {
	const { date, status, done, planned } = day;
	const parts: string[] = [];
	if (date === data.today) parts.push("hoy");
	if (date === cycle.startsOn) parts.push("inicio del ciclo");
	if (date === cycle.endsOn) parts.push("cierre del ciclo");
	if (holidays.has(date)) parts.push("festivo");
	if (done > 0 || status === "below" || status === "today") parts.push(visitCount(done));
	if (status === "met") parts.push("meta cumplida");
	if (status === "below") parts.push(`por debajo de la meta de ${formatInteger(data.goal)}`);
	if (planned > 0) parts.push(plannedCount(planned));
	if (status === "free") parts.push("sin áreas previstas");
	if (status === "out") parts.push("fuera del ciclo");
	if (dated > 0)
		parts.push(
			`${formatInteger(dated)} ${dated === 1 ? "orden puntual pendiente" : "órdenes puntuales pendientes"}`,
		);
	return parts.join(", ");
}

// ── Vistas ────────────────────────────────────────────────────────────

/**
 * Todos los días del ciclo, semana por semana. Con `detailed` (Programación) cada día trae sus
 * áreas; sin él (Seguimiento), solo las cifras.
 */
export function CycleCalendar({
	data,
	detailed = false,
	onCreate,
}: {
	data: CalendarData;
	detailed?: boolean;
	/** Permite crear una orden puntual desde un día. */
	onCreate?: (date: string) => void;
}) {
	const model = useModel(data);
	if (!model) return null;
	return (
		<section aria-label="Calendario del ciclo" className="flex flex-col gap-4">
			<Grid model={model} detailed={detailed} {...(onCreate ? { onCreate } : {})} />
			<Legend goal={data.goal} />
		</section>
	);
}

// ── Rejilla ───────────────────────────────────────────────────────────

function Grid({
	model,
	detailed,
	onCreate,
}: {
	model: Model;
	detailed: boolean;
	onCreate?: (date: string) => void;
}) {
	const weeks = weeksBetween(model.cycle.startsOn, model.cycle.endsOn);
	const [picked, setPicked] = useState<string | null>(null);
	return (
		<>
			<div className="surface overflow-hidden">
				<div aria-hidden="true" className="grid grid-cols-7 border-b border-rule bg-paper-sunk/70">
					{Object.values(WEEKDAY_LABELS).map((label) => (
						<span
							key={label}
							className="px-1 py-2 text-center text-xs font-semibold text-graphite md:px-3 md:text-left"
						>
							{label.slice(0, 3)}
						</span>
					))}
				</div>
				{weeks.map((week, i) => (
					<div
						key={week[0]}
						className="rise grid grid-cols-7 border-b border-rule last:border-b-0"
						style={step(i)}
					>
						{week.map((date) => (
							<DayCell
								key={date}
								model={model}
								date={date}
								detailed={detailed}
								onOpen={() => setPicked(date)}
							/>
						))}
					</div>
				))}
			</div>
			<DayDialog
				model={model}
				date={picked}
				onClose={() => setPicked(null)}
				{...(onCreate
					? {
							onCreate: (date: string) => {
								setPicked(null);
								onCreate(date);
							},
						}
					: {})}
			/>
		</>
	);
}

const SHORT_MONTHS = "ene feb mar abr may jun jul ago sep oct nov dic".split(" ");

function DayCell({
	model,
	date,
	detailed,
	onOpen,
}: {
	model: Model;
	date: string;
	detailed: boolean;
	onOpen: () => void;
}) {
	const { data, cycle, calendar } = model;
	const day = calendar.day(date);
	const visits = model.visits.get(date) ?? [];
	const dated = model.dated.get(date) ?? [];
	const { status, done, planned } = day;
	const isToday = date === data.today;
	/** Inicio y cierre llenan la casilla de azul; adentro todo pasa a blanco. */
	const limit = date === cycle.startsOn || date === cycle.endsOn;
	const soft = limit ? "text-on-brand" : "text-graphite";
	const number = Number(date.slice(8));
	const edge = "min-w-0 border-r border-rule nth-[7n]:border-r-0";

	const counted = done > 0 || status === "below" || status === "today";
	const label = `${WEEKDAY_LABELS[isoWeekday(date)]} ${formatIsoDay(date)}`;
	const text = dayText(model, day, dated.length);
	const mark =
		date === cycle.startsOn
			? "Inicio"
			: date === cycle.endsOn
				? "Cierre"
				: model.holidays.has(date) && status !== "out"
					? "Festivo"
					: null;
	return (
		<button
			type="button"
			onClick={onOpen}
			aria-label={`${label}${text ? `: ${text}` : ""}`}
			aria-current={isToday ? "date" : undefined}
			className={cx(
				edge,
				"flex min-h-19 md:min-h-24 flex-col gap-1 p-1.5 text-left transition-colors duration-(--duration-quick) md:gap-1.5 md:p-2.5",
				"focus-visible:relative focus-visible:z-1 focus-visible:outline-none",
				limit
					? cx(
							"bg-brand text-on-brand hover:bg-brand-strong focus-visible:shadow-[inset_0_0_0_2px_var(--color-ink),inset_0_0_0_4px_var(--color-on-brand)]",
							isToday && "shadow-[inset_0_0_0_3px_var(--color-highlight)]",
						)
					: cx(
							"hover:bg-highlight/50 focus-visible:shadow-[inset_0_0_0_2px_var(--color-ink)]",
							status === "met" && "bg-ok-wash",
							status === "below" && "bg-pending-wash",
							(status === "rest" || status === "out") && "bg-paper-sunk/60",
							isToday && "shadow-[inset_0_0_0_2px_var(--color-brand)]",
						),
			)}
		>
			<span className="flex w-full items-center justify-between gap-1">
				<span
					className={cx(
						"font-mono text-sm whitespace-nowrap",
						isToday
							? cx(
									"rounded-xs px-1.5 font-semibold",
									limit ? "bg-highlight text-ink" : "bg-brand text-on-brand",
								)
							: status === "out"
								? "text-graphite"
								: "font-semibold",
					)}
				>
					{number}
					{(number === 1 || date === cycle.startsOn) && (
						<span className={cx("font-sans text-2xs", number !== 1 && "max-md:sr-only")}>
							{" "}
							{SHORT_MONTHS[Number(date.slice(5, 7)) - 1]}
						</span>
					)}
				</span>
				{mark && (
					<span
						className={cx(
							"inline-flex items-center gap-1 font-semibold",
							limit ? "text-2xs md:text-xs" : "text-2xs text-ink",
						)}
					>
						{limit && (
							<FlagIcon
								aria-hidden="true"
								size={13}
								weight="fill"
								// En teléfono no cabe junto a la marca de hoy; queda el texto de abajo.
								className={cx(isToday && "max-md:hidden")}
							/>
						)}
						<span className="max-md:hidden">{mark}</span>
					</span>
				)}
			</span>
			{counted ? (
				<>
					<span className="flex w-full items-center gap-1 text-xs">
						{status === "met" ? (
							<CheckCircleIcon
								aria-hidden="true"
								size={15}
								weight="fill"
								className={cx("shrink-0 max-sm:size-3", !limit && "text-ok")}
							/>
						) : (
							status === "below" && (
								<CircleHalfIcon
									aria-hidden="true"
									size={15}
									weight="fill"
									className={cx("shrink-0 max-sm:size-3", !limit && "text-pending")}
								/>
							)
						)}
						<span
							className={cx(
								"font-mono text-base leading-tight font-semibold",
								limit
									? "text-on-brand"
									: status === "met"
										? "text-ok"
										: status === "below"
											? "text-pending"
											: "text-ink",
							)}
						>
							{formatInteger(done)}
						</span>
						<span className={cx("truncate max-md:hidden", soft)}>
							{status === "rest" || status === "out"
								? done === 1
									? "realizada"
									: "realizadas"
								: `de ${formatInteger(data.goal)}`}
						</span>
					</span>
					{status !== "rest" && status !== "out" && (
						<span
							className={cx(
								"block h-1 w-full overflow-hidden rounded-xs",
								limit ? "bg-on-brand/30" : "bg-rule",
							)}
							aria-hidden="true"
						>
							<span
								className={cx(
									"grow-x block h-full",
									limit
										? "bg-on-brand"
										: status === "met"
											? "bg-ok"
											: status === "below"
												? "bg-pending-bright"
												: "bg-brand",
								)}
								style={{ width: `${Math.min(100, (done / data.goal) * 100)}%` }}
							/>
						</span>
					)}
				</>
			) : (
				planned > 0 && (
					<span className={cx("flex items-center gap-1 text-xs", soft)}>
						<CircleDashedIcon aria-hidden="true" size={14} className="shrink-0 max-sm:size-3" />
						<span className="font-mono text-sm">{formatInteger(planned)}</span>
						<span className="truncate max-md:hidden">
							{planned === 1 ? "prevista" : "previstas"}
						</span>
					</span>
				)
			)}
			{dated.length > 0 && (
				<Chip
					tone={date < data.today ? "fail" : "pending"}
					Icon={SirenIcon}
					className={detailed ? undefined : "md:mt-auto"}
				>
					<span className="font-mono">{formatInteger(dated.length)}</span>
					<span className="max-md:hidden"> {dated.length === 1 ? "puntual" : "puntuales"}</span>
				</Chip>
			)}
			{detailed && visits.length > 0 && (
				<span className="flex w-full flex-col gap-1 max-md:hidden">
					{visits.slice(0, CHIPS).map((v) => (
						<Chip
							key={v.id}
							tone="ok"
							Icon={v.inCycle ? CheckCircleIcon : SirenIcon}
							className="max-lg:[&>svg]:hidden"
						>
							<span className="font-mono max-lg:tracking-tight">{v.areaCode}</span>
						</Chip>
					))}
					{visits.length > CHIPS && (
						<span className={cx("px-1 text-xs font-semibold", !limit && "text-brand")}>
							y {formatInteger(visits.length - CHIPS)} más
						</span>
					)}
				</span>
			)}
			{limit && (
				<span aria-hidden="true" className="mt-auto text-2xs font-semibold md:hidden">
					{mark}
				</span>
			)}
		</button>
	);
}

const CHIP_TONES = {
	ok: "border-ok/30 text-ink [&>svg]:text-ok",
	pending: "border-pending-bright/50 text-pending",
	fail: "border-fail/50 text-fail-strong",
} as const;

function Chip({
	tone,
	Icon,
	className,
	children,
}: {
	tone: keyof typeof CHIP_TONES;
	Icon: typeof SirenIcon;
	className?: string | undefined;
	children: ReactNode;
}) {
	return (
		<span
			className={cx(
				"flex w-full items-center gap-1 rounded-xs border bg-paper-raised px-1 py-0.5 text-2xs font-semibold md:px-1.5",
				CHIP_TONES[tone],
				className,
			)}
		>
			<Icon aria-hidden="true" size={13} className="shrink-0" />
			<span className="truncate">{children}</span>
		</span>
	);
}

function Legend({ goal }: { goal: number }) {
	return (
		<ul aria-label="Convenciones" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-graphite">
			<li className="flex items-center gap-1.5">
				<CheckCircleIcon aria-hidden="true" size={16} weight="fill" className="text-ok" />
				Meta de {formatInteger(goal)} cumplida
			</li>
			<li className="flex items-center gap-1.5">
				<CircleHalfIcon aria-hidden="true" size={16} weight="fill" className="text-pending" />
				Por debajo de la meta
			</li>
			<li className="flex items-center gap-1.5">
				<CircleDashedIcon aria-hidden="true" size={16} />
				Previstas para terminar a tiempo, sin área asignada
			</li>
			<li className="flex items-center gap-1.5">
				<SirenIcon aria-hidden="true" size={16} />
				Orden puntual
			</li>
			<li className="flex items-center gap-1.5">
				<span
					aria-hidden="true"
					className="inline-flex size-5 items-center justify-center rounded-xs bg-brand text-on-brand"
				>
					<FlagIcon size={13} weight="fill" />
				</span>
				Inicio y cierre del ciclo
			</li>
		</ul>
	);
}

// ── Detalle del día ───────────────────────────────────────────────────

function DayDialog({
	model,
	date,
	onClose,
	onCreate,
}: {
	model: Model;
	date: string | null;
	onClose: () => void;
	onCreate?: (date: string) => void;
}) {
	const day = date ? model.calendar.day(date) : null;
	const visits = (date && model.visits.get(date)) || [];
	const dated = (date && model.dated.get(date)) || [];
	const { today } = model.data;
	const text = day ? dayText(model, day, dated.length) : "";
	return (
		<Dialog
			open={date !== null}
			onClose={onClose}
			title={date ? `${WEEKDAY_LABELS[isoWeekday(date)]} ${formatIsoDay(date)}` : ""}
			description={text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}.` : undefined}
		>
			{date && day && (
				<div className="flex flex-col gap-6">
					{day.planned > 0 && (
						<p className="text-sm">
							{date === today ? "Hoy faltan" : "Ese día harían falta"} {areaCount(day.planned)} para
							terminar el ciclo a tiempo. Puede ser cualquiera de las pendientes.
						</p>
					)}
					{dated.length > 0 && (
						<DayList title={date < today ? "Puntuales vencidas" : "Puntuales pendientes"}>
							{dated.map((o) => (
								<DayRow key={o.id} order={o} detail={WORK_ORDER_KIND_LABELS[o.kind]}>
									<span
										className={cx(
											"inline-flex items-center gap-1 text-xs font-semibold",
											date < today ? "text-fail-strong" : "text-pending",
										)}
									>
										{date < today ? (
											<WarningIcon aria-hidden="true" size={15} weight="fill" />
										) : (
											<SirenIcon aria-hidden="true" size={15} />
										)}
										{date < today ? "Vencida" : "Pendiente"}
									</span>
								</DayRow>
							))}
						</DayList>
					)}
					{visits.length > 0 && (
						<DayList title={`Realizadas (${formatInteger(visits.length)})`}>
							{visits.map((v) => (
								<DayRow
									key={v.id}
									order={v}
									detail={v.inCycle ? undefined : WORK_ORDER_KIND_LABELS[v.kind]}
								>
									<RoundBadge round={v.round} signatures={v.signatures} />
								</DayRow>
							))}
						</DayList>
					)}
					{visits.length === 0 && dated.length === 0 && day.planned === 0 && (
						<p className="text-sm text-graphite">
							{date > today ? "No hay nada para este día." : "No se marcó ninguna área este día."}
						</p>
					)}
					{onCreate && date >= today && (
						<div className="controls">
							<Button
								variant="secondary"
								size="field"
								icon={<PlusIcon size={18} />}
								onClick={() => onCreate(date)}
							>
								Orden puntual para este día
							</Button>
						</div>
					)}
				</div>
			)}
		</Dialog>
	);
}

function DayList({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-1">
			<h3 className="font-semibold">{title}</h3>
			<ul className="divide-y divide-rule">{children}</ul>
		</section>
	);
}

function DayRow({
	order,
	detail,
	children,
}: {
	order: DatedOrder;
	detail?: string | undefined;
	children: ReactNode;
}) {
	return (
		<li>
			<Link
				to="/ronda/$id"
				params={{ id: order.id }}
				className="flex min-h-14 items-center justify-between gap-3 py-2.5 text-ink no-underline hover:bg-highlight/50"
			>
				<span className="flex min-w-0 flex-col">
					<span className="font-mono text-sm font-semibold">{order.areaCode}</span>
					<span className="text-sm">{order.areaName}</span>
					<span className="text-xs text-graphite">
						{order.unitName} · {order.floorName}
						{detail && ` · ${detail}`}
					</span>
				</span>
				<span className="shrink-0">{children}</span>
			</Link>
		</li>
	);
}
