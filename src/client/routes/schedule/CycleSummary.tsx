import { CheckCircleIcon, WarningIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { formatInteger } from "../../../shared/format.ts";
import { cx } from "../../ui/cx.ts";
import { CountUp, ProgressRing } from "../../ui/motion.tsx";
import type { CycleProgress } from "./api.ts";
import { cycleRange, paceOf, paceText } from "./cycle-text.ts";

/** Lo realizado hoy frente a la meta. Al cumplirla lo dice con icono y texto. */
export function TodayGoal({ done, goal }: { done: number; goal: number }) {
	const met = done >= goal;
	return (
		<div className="flex min-w-0 flex-col gap-2">
			<p className="flex items-baseline gap-1.5">
				<CountUp value={done} className="font-mono text-3xl font-semibold" />
				<span className="text-sm text-graphite">de {formatInteger(goal)} hoy</span>
			</p>
			<span
				className="block h-2 w-full overflow-hidden rounded-xs bg-paper-sunk"
				aria-hidden="true"
			>
				<span
					className={cx("grow-x block h-full", met ? "bg-ok" : "bg-brand")}
					style={{ width: `${Math.min(100, (done / goal) * 100)}%` }}
				/>
			</span>
			<p
				className={cx(
					"flex items-center gap-1.5 text-sm",
					met ? "font-semibold text-ok" : "text-graphite",
				)}
			>
				{met && <CheckCircleIcon aria-hidden="true" size={16} weight="fill" />}
				{met
					? "Meta del día cumplida"
					: `Faltan ${formatInteger(goal - done)} para la meta del día`}
			</p>
		</div>
	);
}

/** Avance del ciclo, meta del día y ritmo: igual en Programación y Seguimiento. */
export function CycleSummary({
	progress,
	children,
}: {
	progress: CycleProgress;
	children?: ReactNode;
}) {
	const { cycle } = progress;
	const pace = paceOf(progress);
	if (!cycle || !pace) return null;
	const { text, late } = paceText(pace, progress);
	return (
		<section
			aria-label="Avance del ciclo"
			className="surface grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-6 gap-y-5 p-5 md:grid-cols-[auto_minmax(0,1fr)_minmax(12rem,16rem)] md:gap-x-10"
		>
			<ProgressRing
				value={cycle.total ? cycle.done / cycle.total : 0}
				size={112}
				label={`${formatInteger(cycle.done)} de ${formatInteger(cycle.total)} áreas realizadas en el ciclo`}
			>
				<span className="flex flex-col">
					<CountUp value={cycle.done} className="font-mono text-2xl font-semibold" />
					<span className="text-2xs text-graphite">de {formatInteger(cycle.total)}</span>
				</span>
			</ProgressRing>
			<div
				className={cx(
					"flex min-w-0 flex-col gap-1.5",
					pace.state === "open" && "max-md:order-last max-md:col-span-2",
				)}
			>
				<h2 className="text-lg font-semibold tabular">Ciclo del {cycleRange(cycle)}</h2>
				<p className={cx("flex max-w-prose gap-1.5", late ? "font-semibold text-fail-strong" : "")}>
					{late && (
						<WarningIcon aria-hidden="true" size={18} weight="fill" className="mt-0.5 shrink-0" />
					)}
					{text}
				</p>
				{children}
			</div>
			{pace.state === "open" && <TodayGoal done={progress.doneToday} goal={progress.goal} />}
		</section>
	);
}
