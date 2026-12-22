import {
	CalendarPlusIcon,
	CheckCircleIcon,
	MinusCircleIcon,
	ClockIcon,
	PencilSimpleIcon,
	PlusIcon,
	SparkleIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { hours } from "../../../shared/scheduling/day-limit.ts";
import { formatIsoDay } from "../../../shared/format.ts";
import { isoWeekday, WEEKDAY_LABELS } from "../../../shared/scheduling/days.ts";
import { cx } from "../../ui/cx.ts";
import { step } from "../../ui/motion.tsx";
import { type Entry, type EntryState, groupByDate, SKIPPED, skipReason } from "./month-model.ts";

export const ENTRY_STATES: Record<
	EntryState,
	{ label: string; Icon: typeof ClockIcon; tone: string; chip: string }
> = {
	none: {
		label: "Sin programar",
		Icon: CalendarPlusIcon,
		tone: "text-graphite",
		chip: "border-dashed border-control bg-paper text-ink",
	},
	skipped: {
		label: "No entra este mes",
		Icon: MinusCircleIcon,
		tone: "text-graphite",
		chip: "border-rule bg-paper-sunk text-graphite",
	},
	proposed: {
		label: "Propuesta",
		Icon: SparkleIcon,
		tone: "text-brand",
		chip: "border-dashed border-brand bg-paper-raised text-ink",
	},
	scheduled: {
		label: "Programada",
		Icon: ClockIcon,
		tone: "text-ink",
		chip: "border-brand/40 bg-highlight text-ink",
	},
	overdue: {
		label: "Vencida",
		Icon: WarningIcon,
		tone: "text-fail-strong",
		chip: "border-fail/50 bg-fail-wash text-fail-strong",
	},
	done: {
		label: "Realizada",
		Icon: CheckCircleIcon,
		tone: "text-ok",
		chip: "border-ok/40 bg-ok-wash text-ok",
	},
};

/** El mes en lista: cada día con su fecha a la vista y, por fila, el servicio y el piso. */
export function MonthList({
	entries,
	today,
	names,
	onOpen,
	onAdd,
	onRemove,
}: {
	entries: readonly Entry[];
	today: string;
	names: { one: string; many: string };
	onOpen: (entry: Entry) => void;
	/** Sin días hábiles por delante no hay dónde agregar. */
	onAdd: ((entry: Entry) => void) | null;
	onRemove: (entry: Entry) => void;
}) {
	return (
		<div className="flex flex-col gap-4">
			{groupByDate(entries).map(([key, list], i) => {
				const date = key === SKIPPED ? "" : key;
				const heading = key === SKIPPED ? "No entran este mes" : "Sin programar";
				return (
					<section
						key={key || "sin-fecha"}
						aria-label={date ? formatIsoDay(date) : heading}
						className="rise surface overflow-hidden md:grid md:grid-cols-[11rem_1fr]"
						style={step(i)}
					>
						<header
							className={cx(
								"flex items-center gap-4 border-b border-rule px-4 py-3 md:flex-col md:items-start md:gap-1 md:border-r md:border-b-0 md:py-4",
								date === today ? "bg-highlight" : "bg-paper-sunk/60",
							)}
						>
							{date ? (
								<>
									<p className="flex flex-col">
										<span className="text-xs text-graphite">
											{date === today ? "Hoy, " : ""}
											{WEEKDAY_LABELS[isoWeekday(date)].toLowerCase()}
										</span>
										<time dateTime={date} className="font-mono text-lg font-semibold">
											{formatIsoDay(date)}
										</time>
									</p>
									<p className="text-xs text-graphite tabular max-md:ml-auto max-md:text-right">
										{list.length} {list.length === 1 ? names.one : names.many}
										<br />
										{hours(list.reduce((sum, e) => sum + e.asset.minutes, 0))}
									</p>
								</>
							) : (
								<p className="flex flex-col">
									<span className="font-semibold">{heading}</span>
									<span className="text-xs text-graphite">
										{list.length} {list.length === 1 ? names.one : names.many}
									</span>
								</p>
							)}
						</header>
						<ul className="divide-y divide-rule">
							{list.map((e) => (
								<EntryRow
									key={e.asset.id}
									entry={e}
									onOpen={onOpen}
									onAdd={onAdd}
									onRemove={onRemove}
								/>
							))}
						</ul>
					</section>
				);
			})}
		</div>
	);
}

function EntryRow({
	entry,
	onOpen,
	onAdd,
	onRemove,
}: {
	entry: Entry;
	onOpen: (entry: Entry) => void;
	onAdd: ((entry: Entry) => void) | null;
	onRemove: (entry: Entry) => void;
}) {
	const { asset, state } = entry;
	const { label, Icon, tone } = ENTRY_STATES[state];
	const absent = state === "none" || state === "skipped";
	const action = absent ? onAdd : state === "done" ? null : onRemove;
	return (
		<li className="flex items-stretch">
			<button
				type="button"
				onClick={() => onOpen(entry)}
				className="group grid min-h-14 min-w-0 flex-1 cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 text-left transition-colors hover:bg-paper-sunk lg:grid-cols-[minmax(9rem,1.3fr)_minmax(9rem,1.4fr)_minmax(8rem,1fr)_9rem_1.25rem]"
			>
				<span className="flex min-w-0 flex-col max-lg:contents">
					<span className="font-mono text-sm font-semibold">{asset.code}</span>
					<span className="text-sm max-lg:col-span-2 lg:truncate">{asset.name}</span>
				</span>
				<span className="flex min-w-0 flex-col text-sm max-lg:col-span-2 max-lg:flex-row max-lg:flex-wrap max-lg:items-baseline max-lg:gap-x-1.5">
					<span className="font-semibold max-lg:text-xs lg:truncate">{asset.unitName}</span>
					<span className="text-xs text-graphite">{asset.floorName}</span>
				</span>
				<span className="flex flex-col text-xs text-graphite max-lg:hidden">
					Última visita
					<span className="tabular text-sm text-ink">
						{asset.lastVisit ? formatIsoDay(asset.lastVisit) : "Sin registro"}
					</span>
				</span>
				<span
					className={cx(
						"inline-flex items-center gap-1.5 text-xs font-semibold max-lg:col-start-2 max-lg:row-start-1",
						tone,
					)}
				>
					<Icon aria-hidden="true" size={16} />
					{state === "skipped" ? skipReason(asset) : label}
				</span>
				<PencilSimpleIcon
					aria-hidden="true"
					size={16}
					className="text-graphite opacity-0 transition-opacity group-hover:opacity-100 max-lg:hidden"
				/>
				<span className="sr-only">
					{state === "done" ? "Ver detalle" : "Ver detalle y cambiar la fecha"}
				</span>
			</button>
			<span className="flex w-14 shrink-0 items-center justify-center sm:w-28">
				{action && (
					<button
						type="button"
						onClick={() => action(entry)}
						className={cx(
							"inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-sm font-semibold transition-colors hover:bg-paper-sunk",
							absent ? "text-brand" : "text-graphite hover:text-fail-strong",
						)}
					>
						{absent ? (
							<PlusIcon aria-hidden="true" size={18} />
						) : (
							<MinusCircleIcon aria-hidden="true" size={18} />
						)}
						<span className="max-sm:sr-only">{absent ? "Agregar" : "Quitar"}</span>
						<span className="sr-only"> {asset.code}</span>
					</button>
				)}
			</span>
		</li>
	);
}
