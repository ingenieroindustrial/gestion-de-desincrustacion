import {
	ArrowCounterClockwiseIcon,
	ArrowLeftIcon,
	BroomIcon,
	FlaskIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { type Band, evaluateReading } from "../../../shared/bands/evaluate.ts";
import { formatDate, formatInteger, formatTime } from "../../../shared/format.ts";
import { WORK_ORDER_STATUS_LABELS } from "../../../shared/work-order/states.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { BandScale, Reading } from "../../ui/Reading.tsx";
import { Sparkline } from "../../ui/Sparkline.tsx";
import { StatusTag } from "../../ui/StatusTag.tsx";
import {
	type AtpResult,
	CATEGORY_LABELS,
	type CheckpointToMeasure,
	type OrderDetail,
	orderQuery,
} from "./api.ts";
import { Keypad } from "./Keypad.tsx";

function countPoints(n: number) {
	return n === 1 ? "1 punto" : `${n} puntos`;
}

const LUMINOMETER_KEY = "gd.luminometro";
/** Tiempo para ver el resultado antes de pasar al siguiente punto. */
const ADVANCE_MS = 1100;

interface Captured {
	checkpointId: string;
	rlu: number;
	capturedAt: string;
}

function problemText(error: unknown) {
	if (error instanceof ApiProblem) return error.problem.detail ?? error.problem.title;
	return "Intente de nuevo.";
}

function OrderHeader({ detail, compact }: { detail: OrderDetail; compact: boolean }) {
	const { order, asset } = detail;
	// Durante la captura el teclado manda: encabezado de una línea para que todo quepa sin desplazarse.
	if (compact) {
		return (
			<header className="flex items-center gap-1 border-b border-rule px-2">
				<Link
					to="/campo"
					aria-label="Volver a Mi turno"
					className="flex size-12 shrink-0 items-center justify-center"
				>
					<ArrowLeftIcon aria-hidden size={22} />
				</Link>
				<h1 className="min-w-0 flex-1 truncate py-3 pr-3 text-base font-semibold">{asset.name}</h1>
			</header>
		);
	}
	return (
		<header className="flex flex-col gap-2 border-b border-rule px-4 pt-3 pb-4">
			<Link
				to="/campo"
				className="-ml-1 flex min-h-12 items-center gap-2 self-start px-1 text-base font-semibold"
			>
				<ArrowLeftIcon aria-hidden size={22} />
				Mi turno
			</Link>
			<p className="eyebrow">
				{asset.site} · {asset.floor} · {asset.unit}
			</p>
			<h1 className="text-2xl leading-8 font-semibold">{asset.name}</h1>
			<p className="text-sm text-graphite">
				{asset.typeName} · <span className="font-mono">{order.code}</span>
			</p>
			<div className="flex flex-wrap items-center gap-2">
				<OrderStateBadge status={order.status} />
				<span className="font-mono text-xs text-graphite">
					{formatDate(order.windowStart)} {formatTime(order.windowStart)}–
					{formatTime(order.windowEnd)}
				</span>
				{order.reworkCount > 0 && (
					<span className="text-xs font-semibold text-caution">
						Reproceso {order.reworkCount} de {order.maxReworkAttempts}
					</span>
				)}
			</div>
		</header>
	);
}

function CheckpointList({ points, title }: { points: CheckpointToMeasure[]; title: string }) {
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

/** Paso de limpieza: en ejecución o en reproceso, solo con los puntos que fallaron (§4.4). */
function CleaningStep({ detail, onDone }: { detail: OrderDetail; onDone: () => void }) {
	const rework = detail.order.status === "rework";
	const mutation = useMutation({
		mutationFn: () =>
			api<{ status: string }>(`/field/orders/${detail.order.id}/finish-cleaning`, {
				method: "POST",
				body: {},
			}),
		onSuccess: onDone,
	});
	return (
		<div className="flex flex-col gap-5 p-4">
			{rework && (
				<Message tone="caution" title="Repita la limpieza en los puntos no conformes">
					Después vuelva a medir solo estos puntos. Intento {detail.order.attempt} de{" "}
					{detail.order.maxReworkAttempts + 1}.
				</Message>
			)}
			<CheckpointList
				points={detail.checkpoints}
				title={rework ? "Puntos a repetir" : "Puntos de control de esta orden"}
			/>
			{mutation.error && (
				<Message tone="fail" title="No se pudo finalizar la limpieza">
					{problemText(mutation.error)}
				</Message>
			)}
			<Button size="field" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
				<BroomIcon aria-hidden size={24} />
				{mutation.isPending ? "Guardando…" : "Finalizar limpieza"}
			</Button>
		</div>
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

/** Elección del equipo: luminómetro (recordado en el dispositivo) y lote de hisopos. */
function EquipmentStep({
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
function CaptureStep({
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
function SummaryStep({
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

function ResultStep({ result, points }: { result: AtpResult; points: CheckpointToMeasure[] }) {
	const failing = points.filter((p) => result.failingCheckpointIds.includes(p.id));
	const next = WORK_ORDER_STATUS_LABELS[result.status];
	return (
		<div className="flex flex-col gap-5 p-4">
			{result.allConforming ? (
				<Message tone="ok" title="Todas las lecturas son conformes">
					La orden pasa a «{next}».
					{result.cautionCheckpointIds.length > 0 &&
						` ${countPoints(result.cautionCheckpointIds.length)} en precaución quedan informados a Calidad.`}
				</Message>
			) : result.escalated ? (
				<Message tone="fail" title="Se agotaron los reprocesos permitidos">
					La orden quedó «{next}». Coordinación y Calidad ya fueron avisadas; no repita la limpieza
					hasta recibir instrucciones.
				</Message>
			) : (
				<Message
					tone="caution"
					title={
						failing.length === 1 ? "1 punto no conforme" : `${failing.length} puntos no conformes`
					}
				>
					La orden pasa a «{next}». Repita la limpieza solo en estos puntos y vuelva a medir.
				</Message>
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

type Step = "equipment" | "capture" | "summary";

/** Detalle de la OD en campo: limpieza, equipo, captura, resumen y resultado. */
export function OrderPage() {
	const { id } = useParams({ from: "/app/campo/orden/$id" });
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery(orderQuery(id));
	const [step, setStep] = useState<Step>("equipment");
	const [captured, setCaptured] = useState<Captured[]>([]);
	const [luminometerId, setLuminometerId] = useState<string | null>(null);
	const [swabLotId, setSwabLotId] = useState<string | null>(null);
	const [result, setResult] = useState<AtpResult | null>(null);
	const toSummary = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(toSummary.current), []);

	// Preselecciona el último luminómetro usado y el lote que vence primero.
	useEffect(() => {
		if (!data) return;
		const remembered = localStorage.getItem(LUMINOMETER_KEY);
		setLuminometerId(
			(current) =>
				current ??
				data.luminometers.find((l) => l.id === remembered)?.id ??
				data.luminometers[0]?.id ??
				null,
		);
		setSwabLotId((current) => current ?? data.swabLots[0]?.id ?? null);
	}, [data]);

	const submit = useMutation({
		mutationFn: () =>
			api<AtpResult>(`/field/orders/${id}/atp`, {
				method: "POST",
				body: { luminometerId, swabLotId, readings: captured },
			}),
		onSuccess: (res) => {
			setResult(res);
			void queryClient.invalidateQueries({ queryKey: ["field"] });
		},
	});

	if (isPending) return <p className="p-4 text-graphite">Cargando la orden…</p>;
	if (error || !data) {
		return (
			<div className="p-4">
				<Message
					tone="fail"
					title="No se pudo abrir la orden"
					action={
						<Button variant="secondary" size="field" onClick={() => refetch()}>
							Reintentar
						</Button>
					}
				>
					{problemText(error)}
				</Message>
			</div>
		);
	}

	const status = data.order.status;
	let body;
	if (result) body = <ResultStep result={result} points={data.checkpoints} />;
	else if (status === "in_progress" || status === "rework")
		body = <CleaningStep detail={data} onDone={() => void refetch()} />;
	else if (status !== "pending_atp")
		body = (
			<div className="p-4">
				<Message title="Esta orden no espera lecturas">
					{status === "assigned"
						? "El inicio con escaneo del código QR llega en la Fase 2. En el prototipo, las órdenes «En ejecución» y «Pendiente de luminometría» ya están listas."
						: `Estado actual: ${WORK_ORDER_STATUS_LABELS[status]}.`}
				</Message>
			</div>
		);
	else if (step === "equipment")
		body = (
			<EquipmentStep
				detail={data}
				luminometerId={luminometerId}
				swabLotId={swabLotId}
				onLuminometer={(lid) => {
					setLuminometerId(lid);
					localStorage.setItem(LUMINOMETER_KEY, lid);
				}}
				onSwabLot={setSwabLotId}
				onStart={() => setStep("capture")}
			/>
		);
	else if (step === "capture")
		body = (
			<CaptureStep
				points={data.checkpoints}
				captured={captured}
				onCapture={(entry) => {
					const next = [...captured, entry];
					setCaptured(next);
					if (next.length === data.checkpoints.length)
						toSummary.current = setTimeout(() => setStep("summary"), ADVANCE_MS);
				}}
				onUndo={() => {
					clearTimeout(toSummary.current);
					setCaptured((list) => list.slice(0, -1));
				}}
			/>
		);
	else
		body = (
			<SummaryStep
				points={data.checkpoints}
				captured={captured}
				pending={submit.isPending}
				error={submit.error}
				onSubmit={() => submit.mutate()}
				onEdit={() => {
					submit.reset();
					setStep("capture");
					setCaptured((list) => list.slice(0, -1));
				}}
			/>
		);

	return (
		<div className="flex flex-col">
			<OrderHeader
				detail={data}
				compact={!result && status === "pending_atp" && step !== "equipment"}
			/>
			{body}
		</div>
	);
}
