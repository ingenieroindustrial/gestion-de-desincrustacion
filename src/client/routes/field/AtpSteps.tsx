import { ArrowCounterClockwiseIcon, FlaskIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { type Band, evaluateReading } from "../../../shared/bands/evaluate.ts";
import { formatDate, formatInteger } from "../../../shared/format.ts";
import { WORK_ORDER_STATUS_LABELS } from "../../../shared/work-order/states.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Message } from "../../ui/Message.tsx";
import { BandScale, Reading } from "../../ui/Reading.tsx";
import { Sparkline } from "../../ui/Sparkline.tsx";
import { StatusTag } from "../../ui/StatusTag.tsx";
import {
	type AtpResult,
	CATEGORY_LABELS,
	type CheckpointToMeasure,
	type OrderDetail,
} from "./api.ts";
import { Keypad } from "./Keypad.tsx";

export function countPoints(n: number) {
	return n === 1 ? "1 punto" : `${n} puntos`;
}

export const LUMINOMETER_KEY = "gd.luminometro";
/** Tiempo para ver el resultado antes de pasar al siguiente punto. */
export const ADVANCE_MS = 1100;

export interface Captured {
	checkpointId: string;
	rlu: number;
	capturedAt: string;
}

export function problemText(error: unknown) {
	if (error instanceof ApiProblem) return error.problem.detail ?? error.problem.title;
	if (error instanceof Error) return error.message;
	return "Intente de nuevo.";
}

export function CheckpointList({
	points,
	title,
}: {
	points: CheckpointToMeasure[];
	title: string;
}) {
	return (
		<section className="flex flex-col gap-2">
			<h2 className="eyebrow">{title}</h2>
			<ol className="border-t border-ink">
				{points.map((p, index) => (
					<li key={p.id} className="flex items-center gap-3 border-b border-rule py-3">
						<span className="w-6 font-mono text-sm text-graphite tabular">{index + 1}</span>
						<span className="flex flex-1 flex-col">
							<span className="font-semibold">{p.name}</span>
							<span className="text-xs text-graphite">{CATEGORY_LABELS[p.category]}</span>
						</span>
					</li>
				))}
			</ol>
		</section>
	);
}

function ChipGroup<T extends { id: string }>({
	label,
	items,
	selected,
	onSelect,
	render,
	empty,
}: {
	label: string;
	items: T[];
	selected: string | null;
	onSelect: (id: string) => void;
	render: (item: T) => { title: string; meta: string; warn?: string | undefined };
	empty: string;
}) {
	return (
		<fieldset className="flex flex-col gap-2">
			<legend className="eyebrow mb-2">{label}</legend>
			{items.length === 0 && <p className="text-sm text-fail">{empty}</p>}
			<div className="flex flex-wrap gap-2">
				{items.map((item) => {
					const { title, meta, warn } = render(item);
					const active = item.id === selected;
					return (
						<button
							key={item.id}
							type="button"
							aria-pressed={active}
							onClick={() => onSelect(item.id)}
							className={cx(
								"flex min-h-14 flex-col items-start justify-center rounded-sm border px-4 py-2 text-left",
								active
									? "border-brand bg-highlight text-ink ring-2 ring-brand"
									: "border-control bg-paper-raised text-ink",
							)}
						>
							<span className="font-mono text-base font-semibold">{title}</span>
							<span className="text-xs text-graphite">{meta}</span>
							{warn && <span className="text-xs font-semibold text-caution">{warn}</span>}
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}

/** Elección del instrumento: luminómetro (recordado en el dispositivo) y lote de hisopos. */
export function LuminometerStep({
	detail,
	luminometerId,
	swabLotId,
	onLuminometer,
	onSwabLot,
	onStart,
}: {
	detail: OrderDetail;
	luminometerId: string | null;
	swabLotId: string | null;
	onLuminometer: (id: string) => void;
	onSwabLot: (id: string) => void;
	onStart: () => void;
}) {
	const missingBands = detail.checkpoints.some((p) => p.thresholds === null);
	const exampleBands = detail.checkpoints.some((p) => p.thresholds?.isExample);
	return (
		<div className="flex flex-col gap-6 p-4">
			<ChipGroup
				label="Luminómetro"
				items={detail.luminometers}
				selected={luminometerId}
				onSelect={onLuminometer}
				empty={`No hay luminómetros activos del modelo ${detail.luminometerModel}.`}
				render={(l) => ({
					title: l.serial,
					meta: l.model,
					warn: l.verificationOverdue ? "Verificación vencida" : undefined,
				})}
			/>
			<ChipGroup
				label="Lote de hisopos"
				items={detail.swabLots}
				selected={swabLotId}
				onSelect={onSwabLot}
				empty="No hay lotes de hisopos vigentes."
				render={(s) => ({ title: s.lot, meta: `Vence ${formatDate(s.expiresAt)}` })}
			/>
			<CheckpointList
				points={detail.checkpoints}
				title={`${countPoints(detail.checkpoints.length)} por medir`}
			/>
			{missingBands && (
				<Message tone="fail" title="Faltan bandas de luminometría">
					Calidad debe configurar las bandas de este modelo antes de registrar lecturas.
				</Message>
			)}
			{exampleBands && !missingBands && (
				<Message tone="caution" title="Bandas de ejemplo">
					Los límites vigentes son valores de ejemplo, pendientes de validación por el Comité de
					Infecciones.
				</Message>
			)}
			<Button
				size="field"
				onClick={onStart}
				disabled={!luminometerId || !swabLotId || missingBands || detail.checkpoints.length === 0}
			>
				<FlaskIcon aria-hidden size={24} />
				Comenzar lecturas
			</Button>
		</div>
	);
}

/** Un punto a la vez: teclado grande, resultado inmediato y avance automático (§4.4). */
export function CaptureStep({
	points,
	captured,
	onCapture,
	onUndo,
}: {
	points: CheckpointToMeasure[];
	captured: Captured[];
	onCapture: (entry: Captured) => void;
	onUndo: () => void;
}) {
	const [draft, setDraft] = useState("");
	const [shown, setShown] = useState<Captured | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	const index = shown ? captured.length - 1 : captured.length;
	const point = points[index];
	if (!point?.thresholds) return null;
	const limits = point.thresholds;

	const submit = () => {
		const entry = {
			checkpointId: point.id,
			rlu: Number(draft),
			capturedAt: new Date().toISOString(),
		};
		setShown(entry);
		setDraft("");
		onCapture(entry);
		timer.current = setTimeout(() => setShown(null), ADVANCE_MS);
	};
	const undo = () => {
		clearTimeout(timer.current);
		const last = captured.at(-1);
		setShown(null);
		setDraft(last ? String(last.rlu) : "");
		onUndo();
	};

	return (
		<div className="flex w-full flex-col gap-4 p-4 md:mx-auto md:max-w-xl md:pt-8">
			<div className="flex items-center justify-between gap-3">
				<p
					className="shrink-0 font-mono text-sm font-semibold whitespace-nowrap text-graphite"
					aria-live="polite"
				>
					Punto {index + 1} de {points.length}
				</p>
				<div className="flex min-w-0 gap-1" aria-hidden="true">
					{points.map((p, i) => (
						<span
							key={p.id}
							className={cx(
								"h-1.5 w-5 min-w-1 shrink rounded-xs",
								i < captured.length ? "bg-brand" : "bg-rule",
							)}
						/>
					))}
				</div>
			</div>
			<div className="flex flex-col gap-1">
				<h2 className="text-xl leading-7 font-semibold">{point.name}</h2>
				<p className="text-sm text-graphite">{CATEGORY_LABELS[point.category]}</p>
			</div>

			{shown ? (
				<Reading
					value={shown.rlu}
					limits={limits}
					history={[...point.history, shown.rlu].slice(-8)}
					label="Lectura registrada"
					meta={`Banda v${limits.version}`}
				/>
			) : (
				<div className="border-t border-ink pt-3">
					<div className="flex items-baseline justify-between gap-3">
						<span className="eyebrow">Valor del luminómetro</span>
						{point.history.length > 1 && (
							<span className="flex items-center gap-2 text-xs text-graphite">
								Histórico
								<Sparkline
									values={point.history}
									threshold={limits.passMax}
									width={96}
									height={24}
								/>
							</span>
						)}
					</div>
					<p className="mt-2 flex items-baseline gap-2" aria-live="polite">
						<output
							className={cx(
								"font-mono text-display font-semibold tracking-tight",
								draft === "" && "text-control",
							)}
						>
							{draft === "" ? "0" : formatInteger(Number(draft))}
						</output>
						<span className="font-mono text-lg text-graphite">RLU</span>
					</p>
					<BandScale value={draft === "" ? null : Number(draft)} limits={limits} compact />
				</div>
			)}

			<Keypad
				value={draft}
				onChange={setDraft}
				onSubmit={submit}
				submitLabel={index + 1 === points.length ? "Registrar último" : "Registrar"}
				disabled={shown !== null}
			/>
			<Button variant="quiet" size="field" onClick={undo} disabled={captured.length === 0}>
				<ArrowCounterClockwiseIcon aria-hidden size={22} />
				Deshacer última lectura
			</Button>
		</div>
	);
}

/** Resumen antes de enviar: las lecturas quedan en el dispositivo hasta este paso. */
export function SummaryStep({
	points,
	captured,
	onEdit,
	onSubmit,
	pending,
	error,
}: {
	points: CheckpointToMeasure[];
	captured: Captured[];
	onEdit: () => void;
	onSubmit: () => void;
	pending: boolean;
	error: unknown;
}) {
	const rows = captured.map((entry) => {
		const point = points.find((p) => p.id === entry.checkpointId) as CheckpointToMeasure;
		const band: Band = point.thresholds ? evaluateReading(entry.rlu, point.thresholds) : "fail";
		return { entry, point, band };
	});
	const counts = { pass: 0, caution: 0, fail: 0 };
	for (const r of rows) counts[r.band] += 1;
	return (
		<div className="flex flex-col gap-5 p-4">
			<div>
				<h2 className="text-xl font-semibold">Revise antes de enviar</h2>
				<p className="text-sm text-graphite">
					{counts.pass} conformes · {counts.caution} en precaución · {counts.fail} no conformes
				</p>
			</div>
			<ol className="border-t border-ink">
				{rows.map(({ entry, point, band }) => (
					<li
						key={entry.checkpointId}
						className="flex items-center gap-3 border-b border-rule py-3"
					>
						<span className="flex min-w-0 flex-1 flex-col">
							<span className="truncate font-semibold">{point.name}</span>
							<span className="font-mono text-sm text-graphite">
								{formatInteger(entry.rlu)}&nbsp;RLU
							</span>
						</span>
						<StatusTag band={band} />
					</li>
				))}
			</ol>
			{error !== null && (
				<Message tone="fail" title="No se pudieron enviar las lecturas">
					{problemText(error)} Las lecturas siguen guardadas en esta pantalla.
				</Message>
			)}
			<Button size="field" onClick={onSubmit} disabled={pending}>
				{pending ? "Enviando…" : "Enviar lecturas"}
			</Button>
			<Button variant="secondary" size="field" onClick={onEdit} disabled={pending}>
				<ArrowCounterClockwiseIcon aria-hidden size={22} />
				Corregir la última
			</Button>
		</div>
	);
}

export function ResultStep({
	result,
	points,
	queued,
}: {
	result: AtpResult;
	points: CheckpointToMeasure[];
	/** El resultado se calculó en el teléfono y espera enviarse. */
	queued: boolean;
}) {
	const failing = points.filter((p) => result.failingCheckpointIds.includes(p.id));
	const next = WORK_ORDER_STATUS_LABELS[result.status];
	return (
		<div className="flex flex-col gap-5 p-4">
			{result.allConforming ? (
				<Message tone="ok" title="Todas las lecturas son conformes">
					La orden pasa a «{next}».
					{result.status === "unfit" &&
						" Un equipo quedó fuera de servicio: reverifíquelo para liberar la entrega."}
					{result.cautionCheckpointIds.length > 0 &&
						` ${countPoints(result.cautionCheckpointIds.length)} en precaución quedan resaltados en el informe.`}
				</Message>
			) : result.escalated ? (
				<Message tone="fail" title="Se agotaron los reprocesos permitidos">
					La orden quedó «{next}». Coordinación debe decidir si autoriza un intento adicional o
					acepta la no conformidad; no pida otra relimpieza hasta su decisión.
				</Message>
			) : (
				<Message
					tone="caution"
					title={
						failing.length === 1 ? "1 punto no conforme" : `${failing.length} puntos no conformes`
					}
				>
					La orden pasa a «{next}». Pida al operario relimpiar solo estos puntos y vuelva a
					medirlos.
				</Message>
			)}
			{queued && (
				<p className="text-sm text-graphite">
					Las lecturas quedaron guardadas en el teléfono y se enviarán apenas haya señal.
				</p>
			)}
			{failing.length > 0 && <CheckpointList points={failing} title="Puntos no conformes" />}
			<Link
				to="/campo"
				className="flex min-h-14 items-center justify-center rounded-sm bg-brand px-5 text-lg font-semibold text-on-brand no-underline"
			>
				Volver a Mi turno
			</Link>
		</div>
	);
}
