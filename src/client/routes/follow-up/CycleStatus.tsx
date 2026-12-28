import { CaretRightIcon, CheckCircleIcon, WarningIcon } from "@phosphor-icons/react";
import { useMemo } from "react";
import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { ApiProblem } from "../../lib/api.ts";
import { cx } from "../../ui/cx.ts";
import { Message } from "../../ui/Message.tsx";
import { SkeletonList } from "../../ui/motion.tsx";
import { type UnitProgress, useCycleCalendar } from "../schedule/api.ts";
import { calendarModel, WholeCycleCalendar } from "../schedule/CycleCalendar.tsx";
import { areaCount } from "../schedule/cycle-text.ts";

const oneDecimal = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

/** El estado del ciclo (ADR 0049): cómo va frente a lo esperado, día por día y por servicio. */
export function CycleStatus({
	siteId,
	onUnit,
}: {
	siteId: string | undefined;
	/** Abre las áreas pendientes de un servicio. */
	onUnit: (place: { siteId: string; floorId: string; unitId: string }) => void;
}) {
	const query = useCycleCalendar(siteId);
	const { data } = query;
	const model = useMemo(() => data && calendarModel(data), [data]);
	if (query.isError)
		return (
			<Message tone="fail" title="No se pudo cargar el calendario">
				{query.error instanceof ApiProblem ? query.error.problem.detail : "Intenta de nuevo."}
			</Message>
		);
	if (!data) return <SkeletonList label="Cargando el calendario…" rows={6} />;
	// Sin ciclo, la pantalla ya lo dice arriba.
	if (!model) return null;

	const { cycle, calendar } = model;
	const remaining = cycle.total - cycle.done;
	const diff = cycle.done - calendar.expected;
	const { average, forecast } = calendar;
	const late = forecast !== null && forecast > cycle.endsOn;
	const open = data.today >= cycle.startsOn && data.today <= cycle.endsOn && remaining > 0;

	return (
		<div className="flex flex-col gap-8">
			{open && (
				<dl className="surface grid gap-x-8 gap-y-4 p-5 md:grid-cols-3">
					<Fact
						label="Frente a lo esperado"
						value={
							diff === 0
								? "Al día"
								: `${areaCount(Math.abs(diff))} ${diff > 0 ? "por delante" : "por detrás"}`
						}
						detail={`A esta altura se esperaban ${formatInteger(calendar.expected)} y van ${formatInteger(cycle.done)}.`}
						tone={diff >= 0 ? "ok" : "late"}
					/>
					<Fact
						label="Promedio por día hábil"
						value={average === null ? "Sin datos aún" : oneDecimal.format(average)}
						detail={`La meta es ${formatInteger(data.goal)} al día.`}
					/>
					<Fact
						label="A ese ritmo termina"
						value={
							forecast
								? `el ${formatIsoDay(forecast)}`
								: average
									? "mucho después del cierre"
									: "Sin datos aún"
						}
						detail={`El ciclo cierra el ${formatIsoDay(cycle.endsOn)}.`}
						tone={late || (average !== null && !forecast) ? "late" : forecast ? "ok" : undefined}
					/>
				</dl>
			)}
			<WholeCycleCalendar data={data} />
			<section aria-labelledby="por-servicio" className="flex flex-col gap-3">
				<h2 id="por-servicio" className="text-lg font-semibold">
					Avance por servicio
				</h2>
				<ul className="surface divide-y divide-rule overflow-hidden">
					{data.units.map((u) => (
						<UnitRow
							key={u.id}
							unit={u}
							onOpen={() => onUnit({ siteId: data.siteId, floorId: u.floorId, unitId: u.id })}
						/>
					))}
				</ul>
			</section>
		</div>
	);
}

function Fact({
	label,
	value,
	detail,
	tone,
}: {
	label: string;
	value: string;
	detail: string;
	tone?: "ok" | "late" | undefined;
}) {
	const Icon = tone === "ok" ? CheckCircleIcon : WarningIcon;
	return (
		<div className="flex flex-col gap-0.5">
			<dt className="text-sm text-graphite">{label}</dt>
			<dd
				className={cx(
					"flex items-center gap-1.5 text-lg font-semibold tabular",
					tone === "ok" ? "text-ok" : tone === "late" ? "text-pending" : "text-ink",
				)}
			>
				{tone && <Icon aria-hidden="true" size={18} weight="fill" className="shrink-0" />}
				{value}
			</dd>
			<dd className="text-sm text-graphite">{detail}</dd>
		</div>
	);
}

function UnitRow({ unit: u, onOpen }: { unit: UnitProgress; onOpen: () => void }) {
	const left = u.total - u.done;
	return (
		<li>
			<button
				type="button"
				onClick={onOpen}
				disabled={left === 0}
				className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto_1.25rem] items-center gap-x-4 gap-y-2 px-4 py-3 text-left enabled:hover:bg-highlight/50 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_10rem_1.25rem]"
			>
				<span className="flex min-w-0 flex-col">
					<span className="font-semibold">{u.name}</span>
					<span className="text-xs text-graphite">{u.floorName}</span>
				</span>
				<span
					aria-hidden="true"
					className="block h-2 w-full overflow-hidden rounded-xs bg-paper-sunk max-md:order-last max-md:col-span-3"
				>
					<span
						className={cx("grow-x block h-full", left === 0 ? "bg-ok" : "bg-brand")}
						style={{ width: `${(u.done / u.total) * 100}%` }}
					/>
				</span>
				<span className="flex flex-col text-right text-sm tabular">
					<span className="font-semibold">
						{formatInteger(u.done)} de {formatInteger(u.total)}
					</span>
					{left === 0 ? (
						<span className="inline-flex items-center justify-end gap-1 font-semibold text-ok">
							<CheckCircleIcon aria-hidden="true" size={15} weight="fill" />
							Completo
						</span>
					) : (
						<span className="text-graphite">
							{left === 1 ? "Falta" : "Faltan"} {formatInteger(left)}
						</span>
					)}
				</span>
				{left > 0 && (
					<CaretRightIcon aria-hidden="true" size={18} className="justify-self-end text-graphite" />
				)}
				{left > 0 && <span className="sr-only">Ver pendientes</span>}
			</button>
		</li>
	);
}
