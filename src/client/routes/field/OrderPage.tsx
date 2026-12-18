import {
	ArrowLeftIcon,
	BroomIcon,
	CheckCircleIcon,
	QrCodeIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { tokenFromQr } from "../../../shared/asset-qr.ts";
import { type Band, evaluateAttempt, evaluateReading } from "../../../shared/bands/evaluate.ts";
import { formatDate, formatIsoDay, formatTime } from "../../../shared/format.ts";
import { addDays } from "../../../shared/schemas/work-orders.ts";
import {
	WORK_ORDER_STATUS_LABELS,
	type WorkOrderStatus,
} from "../../../shared/work-order/states.ts";
import type { OutboxEntry } from "../../offline/db.ts";
import { enqueue } from "../../offline/outbox.ts";
import { useOutbox } from "../../offline/useOutbox.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { type AtpResult, type CheckpointToMeasure, type OrderDetail, orderQuery } from "./api.ts";
import {
	ADVANCE_MS,
	type Captured,
	CaptureStep,
	CheckpointList,
	LUMINOMETER_KEY,
	LuminometerStep,
	problemText,
	ResultStep,
	SummaryStep,
} from "./AtpSteps.tsx";
import {
	ChoiceChips,
	EquipmentCard,
	type EquipmentDraft,
	emptyDraft,
	PhotoSection,
	SyncBar,
	TextInput,
} from "./parts.tsx";
import { projected } from "./projection.ts";
import { Scanner } from "./Scanner.tsx";

const nowIso = () => new Date().toISOString();
const bogotaToday = () =>
	new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());

function OrderHeader({
	detail,
	status,
	compact,
}: {
	detail: OrderDetail;
	status: WorkOrderStatus;
	compact: boolean;
}) {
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
				{asset.typeName} · <span className="font-mono">{asset.code}</span> ·{" "}
				<span className="font-mono">{order.code}</span>
			</p>
			<div className="flex flex-wrap items-center gap-2">
				<OrderStateBadge status={status} />
				<span className="font-mono text-xs text-graphite">
					{formatDate(order.windowStart)} {formatTime(order.windowStart)}–
					{formatTime(order.windowEnd)}
				</span>
				{order.reworkCount > 0 && (
					<span className="text-xs font-semibold text-caution">
						Reproceso {order.reworkCount} de {order.maxReworkAttempts + order.extraAttempts}
					</span>
				)}
			</div>
		</header>
	);
}

type Drafts = Record<string, EquipmentDraft>;

function draftsComplete(drafts: Drafts, ids: string[]) {
	return ids.every((id) => drafts[id]?.physicalState && drafts[id]?.functionalState);
}

function equipmentBody(drafts: Drafts, ids: string[]) {
	return ids.map((assetId) => {
		const d = drafts[assetId] ?? emptyDraft;
		return {
			assetId,
			physicalState: d.physicalState,
			functionalState: d.functionalState,
			maintenanceReport: d.maintenanceReport.trim() || null,
			notes: d.notes.trim() || null,
		};
	});
}

/** Confirmar el activo, el estado de los equipos y que la desincrustación se hizo (ADR 0022). */
function ExecutionStep({
	detail,
	scannedToken,
	onIssue,
}: {
	detail: OrderDetail;
	scannedToken: string | null;
	onIssue: () => void;
}) {
	const queryClient = useQueryClient();
	const [token, setToken] = useState<string | null>(scannedToken);
	const [confirmedByCode, setConfirmedByCode] = useState(false);
	const [scanning, setScanning] = useState(false);
	const [scanError, setScanError] = useState<string | null>(null);
	const [drafts, setDrafts] = useState<Drafts>({});
	const [notes, setNotes] = useState("");
	const [showErrors, setShowErrors] = useState(false);
	const [saving, setSaving] = useState(false);
	const ids = detail.equipment.map((e) => e.id);
	const qrOk = token !== null && token === detail.asset.qrToken.toLowerCase();
	const confirmed = qrOk || confirmedByCode;
	const blocking = new Set(detail.settings.blockingFunctionalStates.map((s) => s.toLowerCase()));

	const onScan = useCallback(
		(text: string) => {
			setScanning(false);
			const read = tokenFromQr(text);
			if (read === detail.asset.qrToken.toLowerCase()) {
				setToken(read);
				setScanError(null);
			} else {
				setScanError(
					`El código QR leído no es el de ${detail.asset.name}. Verifique que está en el activo correcto.`,
				);
			}
		},
		[detail.asset],
	);

	async function submit() {
		setShowErrors(true);
		if (!confirmed || !draftsComplete(drafts, ids)) return;
		setSaving(true);
		const equipment = equipmentBody(drafts, ids);
		await enqueue(
			{
				orderId: detail.order.id,
				orderCode: detail.order.code,
				action: {
					kind: "execution",
					unfitEquipment: equipment.some((e) => blocking.has(e.functionalState.toLowerCase())),
				},
				label: "Registro de la ejecución",
				path: `/field/orders/${detail.order.id}/execution`,
				body: {
					method: qrOk ? "qr" : "code",
					qrToken: qrOk ? token : null,
					capturedAt: nowIso(),
					notes: notes.trim() || null,
					equipment,
				},
			},
			queryClient,
		);
		setSaving(false);
		window.scrollTo({ top: 0 });
	}

	return (
		<div className="flex flex-col gap-6 p-4">
			<section className="flex flex-col gap-3" aria-labelledby="activo-titulo">
				<h2 id="activo-titulo" className="eyebrow">
					1 · Confirmar el activo
				</h2>
				{qrOk ? (
					<p className="flex items-center gap-2 font-semibold text-ok">
						<CheckCircleIcon aria-hidden size={22} weight="fill" />
						Activo confirmado con su código QR
					</p>
				) : (
					<>
						<Button size="field" variant="secondary" block onClick={() => setScanning(true)}>
							<QrCodeIcon aria-hidden size={24} />
							Escanear el QR del activo
						</Button>
						<label className="flex min-h-12 items-center gap-3 text-base">
							<input
								type="checkbox"
								checked={confirmedByCode}
								onChange={(e) => setConfirmedByCode(e.target.checked)}
								className="size-6 accent-(--color-brand)"
							/>
							<span>
								La etiqueta no se puede leer: confirmo que estoy en{" "}
								<strong className="font-mono">{detail.asset.code}</strong>
							</span>
						</label>
						{scanError && (
							<Message tone="fail" title="El QR no corresponde">
								{scanError}
							</Message>
						)}
						{showErrors && !confirmed && (
							<p role="alert" className="text-sm font-semibold text-fail">
								Escanee el QR o confirme el activo por su código.
							</p>
						)}
					</>
				)}
			</section>

			{detail.equipment.length > 0 && (
				<section className="flex flex-col gap-4" aria-labelledby="equipos-titulo">
					<h2 id="equipos-titulo" className="eyebrow">
						2 · Estado{" "}
						{detail.equipment.length === 1
							? "del equipo"
							: `de los ${detail.equipment.length} equipos`}
					</h2>
					{detail.equipment.map((item) => (
						<EquipmentCard
							key={item.id}
							item={item}
							draft={drafts[item.id] ?? emptyDraft}
							config={detail.settings}
							showErrors={showErrors}
							onChange={(draft) => setDrafts((all) => ({ ...all, [item.id]: draft }))}
						/>
					))}
				</section>
			)}

			<section className="flex flex-col gap-4" aria-labelledby="ejecucion-titulo">
				<h2 id="ejecucion-titulo" className="eyebrow">
					{detail.equipment.length > 0 ? "3" : "2"} · Desincrustación realizada
				</h2>
				<TextInput
					label="Observaciones"
					hint="Opcional"
					value={notes}
					onChange={setNotes}
					maxLength={1000}
					multiline
				/>
			</section>

			<Button size="field" block onClick={() => void submit()} disabled={saving}>
				<BroomIcon aria-hidden size={24} />
				{saving ? "Guardando…" : "Registrar ejecución"}
			</Button>
			<Button size="field" variant="secondary" block onClick={onIssue}>
				<WarningIcon aria-hidden size={22} />
				No se pudo ejecutar
			</Button>
			<Scanner open={scanning} onClose={() => setScanning(false)} onResult={onScan} />
		</div>
	);
}

/** Novedad: la OD no se ejecutó; queda con fecha sugerida para que Coordinación reprograme (§4.3). */
function IssueStep({ detail, onCancel }: { detail: OrderDetail; onCancel: () => void }) {
	const queryClient = useQueryClient();
	const today = bogotaToday();
	const [reason, setReason] = useState("");
	const [detailText, setDetailText] = useState("");
	const [date, setDate] = useState(addDays(today, 1));
	const [showErrors, setShowErrors] = useState(false);
	const needsDetail = reason === "other";
	const errors = {
		reason: !reason ? "Seleccione el motivo." : undefined,
		detail: needsDetail && !detailText.trim() ? "Describa la novedad." : undefined,
		date: !date || date < today ? "La fecha sugerida no puede ser anterior a hoy." : undefined,
	};
	async function submit() {
		setShowErrors(true);
		if (errors.reason || errors.detail || errors.date) return;
		await enqueue(
			{
				orderId: detail.order.id,
				orderCode: detail.order.code,
				action: { kind: "issue" },
				label: "Novedad",
				path: `/field/orders/${detail.order.id}/issue`,
				body: {
					reasonCode: reason,
					detail: detailText.trim() || null,
					suggestedDate: date,
					capturedAt: nowIso(),
				},
			},
			queryClient,
		);
	}
	return (
		<div className="flex flex-col gap-6 p-4">
			<div>
				<h2 className="text-xl font-semibold">Registrar novedad</h2>
				<p className="text-sm text-graphite">
					La orden queda como no ejecutada y Coordinación decide si la reprograma.
				</p>
			</div>
			<ChoiceChips
				legend="Motivo"
				options={detail.settings.issueReasons.map((r) => ({ value: r.code, label: r.label }))}
				value={reason}
				onChange={setReason}
				error={showErrors ? errors.reason : undefined}
			/>
			<TextInput
				label="Detalle"
				hint={needsDetail ? "Obligatorio" : "Opcional"}
				value={detailText}
				onChange={setDetailText}
				maxLength={500}
				multiline
				error={showErrors ? errors.detail : undefined}
			/>
			<TextInput
				label="Fecha sugerida para reprogramar"
				type="date"
				min={today}
				value={date}
				onChange={setDate}
				error={showErrors ? errors.date : undefined}
			/>
			<Button size="field" block onClick={() => void submit()}>
				Registrar novedad
			</Button>
			<Button size="field" variant="quiet" block onClick={onCancel}>
				Volver al registro
			</Button>
		</div>
	);
}

/** Reproceso: el operario relimpia los puntos no conformes y Biomédica lo registra (ADR 0022). */
function ReworkStep({ detail, points }: { detail: OrderDetail; points: CheckpointToMeasure[] }) {
	const queryClient = useQueryClient();
	const [notes, setNotes] = useState("");
	const [saving, setSaving] = useState(false);
	async function submit() {
		setSaving(true);
		await enqueue(
			{
				orderId: detail.order.id,
				orderCode: detail.order.code,
				action: { kind: "rework_done" },
				label: "Relimpieza",
				path: `/field/orders/${detail.order.id}/rework-done`,
				body: { capturedAt: nowIso(), notes: notes.trim() || null },
			},
			queryClient,
		);
		setSaving(false);
	}
	return (
		<div className="flex flex-col gap-5 p-4">
			{detail.rejection ? (
				<Message tone="caution" title="El servicio rechazó la entrega">
					{detail.rejection.receiverName ? `${detail.rejection.receiverName}: ` : ""}
					{detail.rejection.reason}. Relimpie y vuelva a medir todos los puntos.
				</Message>
			) : (
				<Message tone="caution" title="Relimpieza de los puntos no conformes">
					Cuando el operario termine de relimpiar estos puntos, regístrelo y vuelva a medirlos.
				</Message>
			)}
			<CheckpointList points={points} title="Puntos a relimpiar" />
			<TextInput
				label="Observaciones"
				hint="Opcional"
				value={notes}
				onChange={setNotes}
				multiline
			/>
			<Button size="field" block onClick={() => void submit()} disabled={saving}>
				<BroomIcon aria-hidden size={24} />
				Registrar relimpieza y medir
			</Button>
		</div>
	);
}

/** NO APTO: Biomédica reverifica los equipos que bloquean la entrega. */
function ReverifyStep({ detail }: { detail: OrderDetail }) {
	const queryClient = useQueryClient();
	const pending = detail.checks.filter((c) => c.unfit);
	const ids = pending.map((c) => c.assetId);
	const [drafts, setDrafts] = useState<Drafts>({});
	const [showErrors, setShowErrors] = useState(false);
	const blocking = new Set(detail.settings.blockingFunctionalStates.map((s) => s.toLowerCase()));
	async function submit() {
		setShowErrors(true);
		if (!draftsComplete(drafts, ids)) return;
		const equipment = equipmentBody(drafts, ids);
		await enqueue(
			{
				orderId: detail.order.id,
				orderCode: detail.order.code,
				action: {
					kind: "reverify",
					allFit: equipment.every((e) => !blocking.has(e.functionalState.toLowerCase())),
				},
				label: "Reverificación de equipos",
				path: `/field/orders/${detail.order.id}/reverify`,
				body: { capturedAt: nowIso(), equipment },
			},
			queryClient,
		);
	}
	return (
		<div className="flex flex-col gap-5 p-4">
			<Message tone="fail" title="Equipo fuera de servicio">
				La entrega espera hasta que el equipo vuelva a funcionar. Cuando mantenimiento lo repare,
				registre su nuevo estado.
			</Message>
			{pending.map((check) => (
				<div key={check.assetId} className="flex flex-col gap-2">
					<p className="text-sm text-graphite">
						Último registro: {check.functionalState} · {formatDate(check.capturedAt)}{" "}
						{formatTime(check.capturedAt)}
						{check.maintenanceReport ? ` · Reporte ${check.maintenanceReport}` : ""}
					</p>
					<EquipmentCard
						item={{ id: check.assetId, code: check.code, name: check.name }}
						draft={drafts[check.assetId] ?? emptyDraft}
						config={detail.settings}
						showErrors={showErrors}
						onChange={(draft) => setDrafts((all) => ({ ...all, [check.assetId]: draft }))}
					/>
				</div>
			))}
			<Button size="field" block onClick={() => void submit()}>
				Registrar reverificación
			</Button>
		</div>
	);
}

/** Resumen de lo registrado: queda para la entrega con firma del receptor (Fase 3). */
function RecordSummary({ detail }: { detail: OrderDetail }) {
	return (
		<section className="flex flex-col gap-3" aria-labelledby="registro-titulo">
			<h2 id="registro-titulo" className="eyebrow">
				Registro
			</h2>
			<dl className="flex flex-col border-t border-ink text-sm">
				{detail.execution && (
					<div className="flex justify-between gap-3 border-b border-rule py-2">
						<dt className="text-graphite">Ejecución</dt>
						<dd className="text-right">
							{formatDate(detail.execution.capturedAt)} {formatTime(detail.execution.capturedAt)} ·{" "}
							{detail.execution.executedBy}
							{detail.execution.scanMethod === "qr" ? " · QR" : " · por código"}
						</dd>
					</div>
				)}
				{detail.checks.map((c) => (
					<div key={c.assetId} className="flex justify-between gap-3 border-b border-rule py-2">
						<dt className="text-graphite">
							{c.name} <span className="font-mono">{c.code}</span>
						</dt>
						<dd className="text-right">
							{c.physicalState} · {c.functionalState}
						</dd>
					</div>
				))}
				{detail.acceptance && (
					<div className="flex flex-col gap-1 border-b border-rule py-2">
						<dt className="font-semibold text-caution">No conformidad aceptada por Coordinación</dt>
						<dd>
							{detail.acceptance.justification} · {detail.acceptance.acceptedBy}
						</dd>
					</div>
				)}
			</dl>
		</section>
	);
}

type AtpStage = "instrument" | "capture" | "summary";

/** Luminometría: instrumento, captura punto a punto, resumen y resultado (§4.4). */
function AtpFlow({
	detail,
	points,
	entries,
	onCompact,
	onResult,
}: {
	detail: OrderDetail;
	points: CheckpointToMeasure[];
	entries: OutboxEntry[];
	onCompact: (compact: boolean) => void;
	/** El resultado vive en la página: la sincronización y la recarga no deben borrarlo. */
	onResult: (result: AtpResult) => void;
}) {
	const queryClient = useQueryClient();
	const [stage, setStage] = useState<AtpStage>("instrument");
	const [captured, setCaptured] = useState<Captured[]>([]);
	const [luminometerId, setLuminometerId] = useState<string | null>(null);
	const [swabLotId, setSwabLotId] = useState<string | null>(null);
	const [error, setError] = useState<unknown>(null);
	const toSummary = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(toSummary.current), []);
	useEffect(() => onCompact(stage !== "instrument"), [stage, onCompact]);

	// Preselecciona el último luminómetro usado y el lote que vence primero.
	useEffect(() => {
		const remembered = localStorage.getItem(LUMINOMETER_KEY);
		setLuminometerId(
			(current) =>
				current ??
				detail.luminometers.find((l) => l.id === remembered && !l.verificationOverdue)?.id ??
				detail.luminometers.find((l) => !l.verificationOverdue)?.id ??
				null,
		);
		setSwabLotId((current) => current ?? detail.swabLots[0]?.id ?? null);
	}, [detail]);

	async function submit() {
		setError(null);
		try {
			const bands = captured.map((c) => {
				const point = points.find((p) => p.id === c.checkpointId);
				const band: Band = point?.thresholds ? evaluateReading(c.rlu, point.thresholds) : "fail";
				return { checkpointId: c.checkpointId, rlu: c.rlu, band };
			});
			const attempt = evaluateAttempt(bands, {
				cautionCountsAsPass: detail.settings.cautionCountsAsPass,
			});
			const entry = await enqueue(
				{
					orderId: detail.order.id,
					orderCode: detail.order.code,
					action: { kind: "atp", allConforming: attempt.allConforming },
					label: "Lecturas de luminometría",
					path: `/field/orders/${detail.order.id}/atp`,
					body: { luminometerId, swabLotId, readings: captured },
					failing: attempt.failingCheckpointIds,
				},
				queryClient,
			);
			const next = projected(
				{ ...detail.order, hasUnfitEquipment: detail.checks.some((c) => c.unfit) },
				[...entries, entry],
			);
			onCompact(false);
			onResult({
				status: next.status,
				escalated: next.status === "escalated",
				attempt: detail.order.attempt,
				allConforming: attempt.allConforming,
				failingCheckpointIds: attempt.failingCheckpointIds,
				cautionCheckpointIds: attempt.cautionCheckpointIds,
				readings: bands,
			});
		} catch (e) {
			setError(e);
		}
	}

	if (stage === "instrument")
		return (
			<LuminometerStep
				detail={{ ...detail, checkpoints: points }}
				luminometerId={luminometerId}
				swabLotId={swabLotId}
				onLuminometer={(lid) => {
					setLuminometerId(lid);
					localStorage.setItem(LUMINOMETER_KEY, lid);
				}}
				onSwabLot={setSwabLotId}
				onStart={() => setStage("capture")}
			/>
		);
	if (stage === "capture")
		return (
			<CaptureStep
				points={points}
				captured={captured}
				onCapture={(entry) => {
					const next = [...captured, entry];
					setCaptured(next);
					if (next.length === points.length)
						toSummary.current = setTimeout(() => setStage("summary"), ADVANCE_MS);
				}}
				onUndo={() => {
					clearTimeout(toSummary.current);
					setCaptured((list) => list.slice(0, -1));
				}}
			/>
		);
	return (
		<SummaryStep
			points={points}
			captured={captured}
			pending={false}
			error={error}
			onSubmit={() => void submit()}
			onEdit={() => {
				setStage("capture");
				setCaptured((list) => list.slice(0, -1));
			}}
		/>
	);
}

/** Detalle de la OD en campo para el responsable de Biomédica (ADR 0022). */
export function OrderPage() {
	const { id } = useParams({ from: "/app/campo/orden/$id" });
	const search = useSearch({ from: "/app/campo/orden/$id" });
	const { data, error, isPending, refetch } = useQuery(orderQuery(id));
	const outbox = useOutbox(id);
	const [reporting, setReporting] = useState(false);
	const [compact, setCompact] = useState(false);
	const [atpResult, setAtpResult] = useState<{
		result: AtpResult;
		points: CheckpointToMeasure[];
	} | null>(null);
	const onCompact = useCallback((value: boolean) => setCompact(value), []);

	const pendingEntries = useMemo(
		() => outbox.entries.filter((e) => e.state === "pending"),
		[outbox.entries],
	);
	const projection = data
		? projected(
				{ ...data.order, hasUnfitEquipment: data.checks.some((c) => c.unfit) },
				pendingEntries,
			)
		: null;

	if (isPending) return <p className="p-4 text-graphite">Cargando la orden…</p>;
	if (error || !data || !projection) {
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

	const status = projection.status;
	// Sin señal, tras una lectura no conforme se miden solo los puntos que el teléfono marcó.
	const lastAtp = [...pendingEntries].reverse().find((e) => e.action.kind === "atp");
	const points =
		lastAtp?.failing &&
		lastAtp.failing.length > 0 &&
		(status === "rework" || status === "pending_atp")
			? data.checkpoints.filter((p) => lastAtp.failing?.includes(p.id))
			: data.checkpoints;
	const showPhotos = !["closed", "cancelled", "not_executed"].includes(status);

	let body;
	if (atpResult) {
		body = (
			<ResultStep
				result={atpResult.result}
				points={atpResult.points}
				queued={pendingEntries.some((e) => e.action.kind === "atp")}
			/>
		);
	} else if (status === "scheduled" || status === "assigned") {
		body = reporting ? (
			<IssueStep detail={data} onCancel={() => setReporting(false)} />
		) : (
			<ExecutionStep
				detail={data}
				scannedToken={search.qr ?? null}
				onIssue={() => setReporting(true)}
			/>
		);
	} else if (status === "pending_atp") {
		body = (
			<AtpFlow
				// Solo un intento nuevo o una medición encolada reinician la captura. Antes la clave
				// usaba todas las acciones pendientes: si la relimpieza se sincronizaba mientras
				// Biomédica medía, la captura se perdía (lo encontró el E2E en WebKit, Fase 5).
				key={`${data.order.attempt}-${pendingEntries.filter((e) => e.action.kind === "atp").length}`}
				detail={data}
				points={points}
				entries={pendingEntries}
				onCompact={onCompact}
				onResult={(result) => setAtpResult({ result, points })}
			/>
		);
	} else if (status === "rework") {
		body = <ReworkStep detail={data} points={points} />;
	} else if (status === "unfit") {
		body = data.checks.some((c) => c.unfit) ? (
			<ReverifyStep detail={data} />
		) : (
			<div className="p-4">
				<Message tone="fail" title="Equipo fuera de servicio">
					El registro está por enviarse. Cuando llegue al servidor podrá reverificar el equipo.
				</Message>
			</div>
		);
	} else if (status === "escalated") {
		body = (
			<div className="p-4">
				<Message tone="fail" title="Esperando la decisión de Coordinación">
					Se agotaron los reprocesos permitidos. Coordinación debe autorizar un intento adicional o
					aceptar la no conformidad.
				</Message>
			</div>
		);
	} else if (status === "pending_handover") {
		body = (
			<div className="flex flex-col gap-5 p-4">
				<Message tone="ok" title="Lista para la entrega">
					La desincrustación y la luminometría quedaron registradas. Presente la entrega al servicio
					para que el receptor la revise y firme.
				</Message>
				{pendingEntries.length > 0 ? (
					<Message tone="caution" title="Faltan registros por enviar">
						Cuando el teléfono tenga señal y se envíen los registros, podrá abrir la entrega.
					</Message>
				) : (
					<Link
						to="/entrega/$id"
						params={{ id: data.order.id }}
						className={buttonClasses("primary", "field", true)}
					>
						Entregar al servicio
					</Link>
				)}
				<RecordSummary detail={data} />
			</div>
		);
	} else if (status === "not_executed") {
		body = (
			<div className="p-4">
				<Message tone="caution" title="Novedad registrada">
					{data.issue
						? `${data.issue.reason}. Fecha sugerida: ${formatIsoDay(data.issue.suggestedDate)}.`
						: "La novedad está por enviarse."}{" "}
					Coordinación decide la reprogramación.
				</Message>
			</div>
		);
	} else {
		body = (
			<div className="p-4">
				<Message title={`Estado: ${WORK_ORDER_STATUS_LABELS[status]}`}>
					Esta orden no espera registros en campo.
				</Message>
			</div>
		);
	}

	const atpCompact = compact && status === "pending_atp";
	return (
		<div className="flex flex-col">
			<OrderHeader detail={data} status={status} compact={atpCompact} />
			{!atpCompact &&
				(outbox.pending > 0 ||
					outbox.rejected.length > 0 ||
					!outbox.online ||
					data.offlineCopy) && (
					<div className="border-b border-rule px-4 py-2">
						<SyncBar state={outbox} />
					</div>
				)}
			{body}
			{showPhotos && !atpCompact && !reporting && (
				<div className="border-t border-rule p-4">
					<PhotoSection detail={data} queued={pendingEntries} />
				</div>
			)}
			{(status === "pending_atp" || status === "rework") &&
				!atpCompact &&
				data.checks.length > 0 && (
					<div className="border-t border-rule p-4">
						<RecordSummary detail={data} />
					</div>
				)}
		</div>
	);
}
