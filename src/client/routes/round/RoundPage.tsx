import {
	ArrowLeftIcon,
	CheckCircleIcon,
	FloppyDiskIcon,
	PencilSimpleIcon,
	PrinterIcon,
} from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { formatDateTime } from "../../../shared/format.ts";
import { roundMissing } from "../../../shared/round/schemas.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { dropDraft } from "../../offline/cache.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field, TextArea } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { DrawnCheck, SkeletonList } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { OutboxBar } from "../../ui/OutboxBar.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { TeamTag } from "../schedule/filters.tsx";
import { type RoundDetail, type RoundOrder, ROUNDS_KEY, roundQuery } from "./api.ts";
import { draftMissing, errorFields, missingErrors } from "./form-model.ts";
import { MissingFields } from "./MissingFields.tsx";
import { READINGS_ID, RoundForm } from "./RoundForm.tsx";
import { RoundSheet } from "./RoundSheet.tsx";
import { RoundSummary } from "./RoundSummary.tsx";
import { ClearSignatures, Signatures } from "./Signatures.tsx";
import { type LocalRound, useLocalRound, useRoundEditor, visitDay } from "./useRoundEditor.ts";

/** La hoja del área en el día de la visita. */
const sheetOf = (order: RoundOrder) => {
	const day = visitDay(order);
	return day
		? {
				from: day,
				to: day,
				roomId: order.roomId ?? order.assetId,
				view: "sheets" as const,
			}
		: { ids: order.id };
};

/** Ronda de una visita (ADR 0029): llenar, firmar y ver el informe. */
export function RoundPage({ id }: { id: string }) {
	const detail = useQuery(roundQuery(id));
	const local = useLocalRound(id);
	const order = detail.data?.order;
	const router = useRouter();
	const fromReport =
		useLocation({ select: (l) => l.hash === READINGS_ID }) && router.history.canGoBack();
	return (
		<>
			<PageHeader
				title={order ? `${order.assetCode} · ${order.assetName}` : "Ronda"}
				eyebrow="Ronda actividades desincrustación"
				actions={
					<>
						{fromReport ? (
							<Button
								variant="quiet"
								icon={<ArrowLeftIcon size={18} />}
								onClick={() => router.history.back()}
							>
								Volver al informe
							</Button>
						) : (
							<Link to="/ronda" className={buttonClasses("quiet")}>
								<ArrowLeftIcon aria-hidden="true" size={18} />
								Rondas
							</Link>
						)}
						{detail.data?.round && visitDay(detail.data.order) && (
							<Link
								to="/ronda/informe"
								search={sheetOf(detail.data.order)}
								className={buttonClasses("secondary")}
							>
								<PrinterIcon aria-hidden="true" size={18} />
								Ver hoja del día
							</Link>
						)}
					</>
				}
			>
				{order && (
					<span className="flex flex-wrap items-center gap-2">
						<OrderStateBadge status={order.status} scheduledDate={order.scheduledDate} />
						<TeamTag />
						{order.unitName} · {order.floorName} · {order.code}
					</span>
				)}
			</PageHeader>
			<div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 md:px-8">
				<OutboxBar orderId={id} />
				{detail.isError ? (
					<Message tone="fail" title="No se pudo abrir la ronda">
						{detail.error instanceof ApiProblem
							? detail.error.problem.code === "network_error"
								? "Esta ronda no está guardada en el dispositivo. Ábrela una vez con señal para poder llenarla sin conexión."
								: (detail.error.problem.detail ?? detail.error.problem.title)
							: "Intenta de nuevo."}
					</Message>
				) : !detail.data || !local.data ? (
					<SkeletonList label="Abriendo la ronda…" rows={4} />
				) : (
					<RoundBody id={id} detail={detail.data} local={local.data} />
				)}
			</div>
		</>
	);
}

function RoundBody({ id, detail, local }: { id: string; detail: RoundDetail; local: LocalRound }) {
	const { order, round } = detail;
	const editor = useRoundEditor({ detail, local });
	const { canWrite, locked, done, dirty, busy, draft, errors, problem, notice, signatures } =
		editor;
	const [clearing, setClearing] = useState(false);
	const errorRef = useRef<HTMLDivElement>(null);
	// Desde el informe se llega a registrar la luminometría: la pantalla abre ahí.
	useEffect(() => {
		if (window.location.hash === `#${READINGS_ID}`)
			document.getElementById(READINGS_ID)?.scrollIntoView({ block: "start" });
	}, []);

	const content = editor.saved;
	// Con el formulario abierto cuenta lo que hay en pantalla: la lista se acorta mientras se llena.
	const missing = locked ? (content ? roundMissing(content) : []) : draftMissing(draft);
	// En una visita nueva no se marca nada hasta el primer guardado.
	const marked = content !== null || Object.keys(errors).length > 0;
	const shownErrors = marked ? { ...missingErrors(draft), ...errors } : errors;
	const save = async (markDone: boolean) => {
		if ((await editor.save(markDone)) !== "invalid") return;
		window.requestAnimationFrame(() => {
			const first = document.querySelector<HTMLElement>('#contenido [aria-invalid="true"]');
			(first ?? errorRef.current)?.focus();
		});
	};

	const reviewed = signatures.some((s) => s.role === "reviewed");
	return (
		<>
			{order.status === "closed" && !reviewed && (
				<Message tone="caution" title="Falta la firma de quien revisa">
					{order.closedAt && `Entrega y recibido firmaron el ${formatDateTime(order.closedAt)}. `}
					La ronda pasa a Firmadas cuando tenga las tres firmas.
				</Message>
			)}
			{order.status === "closed" && reviewed && (
				<div className="rise flex items-center gap-4 rounded-lg border border-ok/40 bg-ok-wash p-4">
					<span className="text-ok">
						<DrawnCheck size={34} />
					</span>
					<p>
						<span className="block text-lg font-semibold">Ronda firmada</span>
						<span className="text-sm">
							Tiene las tres firmas.
							{order.closedAt && ` Se cerró el ${formatDateTime(order.closedAt)}.`}
						</span>
					</p>
				</div>
			)}
			{order.status === "cancelled" && (
				<Message tone="caution" title="La orden está cancelada">
					No se puede llenar su ronda.
				</Message>
			)}

			{locked ? (
				content ? (
					<>
						<div className="surface p-4 md:hidden">
							<RoundSummary order={order} round={content} />
						</div>
						<div
							className="round-preview max-md:hidden overflow-x-auto rounded-lg bg-paper-sunk p-4 [&>*]:mx-auto"
							tabIndex={0}
							role="region"
							aria-label="Ronda guardada"
						>
							<RoundSheet
								visits={[
									{
										order,
										visitDate: visitDay(order) ?? content.roundDate,
										round: { ...content, signatures: round?.signatures ?? [] },
									},
								]}
							/>
						</div>
					</>
				) : (
					order.status !== "cancelled" && (
						<Message title="Esta ronda todavía no se ha llenado">
							La llena Biomédica o el Líder.
						</Message>
					)
				)
			) : (
				<form
					className="flex flex-col gap-5"
					noValidate
					onSubmit={(e) => {
						e.preventDefault();
						void save(!done);
					}}
				>
					{local.draft && (
						<Message
							title="Se recuperó lo que habías escrito"
							action={
								<Button variant="secondary" onClick={editor.discard}>
									Descartar y empezar de lo guardado
								</Button>
							}
						>
							Del {formatDateTime(local.draft.savedAt)}. Guarda para que lo vean los demás.
						</Message>
					)}
					<RoundForm
						draft={draft}
						errors={shownErrors}
						rluLimit={detail.rluLimit}
						unitName={order.unitName}
						orderId={id}
						ownEquipment={detail.suggestions.equipment}
						areaEquipment={detail.suggestions.areaEquipment ?? []}
						onChange={editor.change}
					/>
					<div ref={errorRef} tabIndex={-1} className="flex flex-col gap-3 empty:hidden">
						{Object.keys(errors).length > 0 && (
							<Message tone="fail" title="No se guardó. Completa estos campos">
								<MissingFields label="Campos por corregir" items={errorFields(draft, errors)} />
							</Message>
						)}
						{problem && (
							<Message
								tone="fail"
								title={problem.problem.title}
								action={
									problem.code === "round_newer" && (
										<Button
											variant="secondary"
											onClick={() => void dropDraft(id).then(() => window.location.reload())}
										>
											Ver la versión vigente
										</Button>
									)
								}
							>
								{problem.problem.detail ??
									Object.values(problem.problem.errors ?? {})
										.flat()
										.join(" ")}
							</Message>
						)}
						{notice && !dirty && (
							<Message
								tone="ok"
								title={notice === "sent" ? "Ronda guardada" : "Ronda guardada en este dispositivo"}
							>
								{notice === "queued" && "Se enviará automáticamente al volver la señal. "}
								{missing.length > 0
									? "Para firmarla, completa lo que falta. La lista está en Firmas."
									: "Ya puedes firmarla."}
							</Message>
						)}
					</div>
					<div className="flex flex-col gap-3 lg:flex-row-reverse lg:justify-start">
						<Button
							type="submit"
							size="field"
							icon={done ? <FloppyDiskIcon size={22} /> : <CheckCircleIcon size={22} />}
							disabled={busy || (done && !dirty)}
						>
							{busy ? "Guardando…" : done ? "Guardar cambios" : "Guardar como realizada"}
						</Button>
						{!done && (
							<Button
								size="field"
								variant="secondary"
								icon={<FloppyDiskIcon size={22} />}
								onClick={() => void save(false)}
								disabled={busy || !dirty}
							>
								Guardar avance
							</Button>
						)}
						{done && !dirty && !busy && !notice && (
							<p className="self-center text-sm text-graphite">No hay cambios por guardar.</p>
						)}
					</div>
				</form>
			)}

			{order.status !== "cancelled" && (content || canWrite) && (
				<Signatures
					order={order}
					content={content}
					signatures={signatures}
					acceptanceText={detail.policy?.acceptanceText ?? null}
					canSign={canWrite}
					missing={missing}
					linked={!locked}
					unsaved={!locked && dirty}
				/>
			)}
			{canWrite &&
				(order.status === "done" || order.status === "closed") &&
				signatures.length < 3 && (
					<p className="text-sm">
						El área y los equipos que están en ella salen en la misma hoja y se firman juntos.{" "}
						<Link to="/ronda/informe" search={sheetOf(order)}>
							Ver la hoja del día
						</Link>
					</p>
				)}
			{canWrite &&
				signatures.length > 0 &&
				!signatures.some((s) => s.queued) &&
				order.status !== "closed" && (
					<div>
						<Button
							variant="secondary"
							size="field"
							icon={<PencilSimpleIcon size={20} />}
							onClick={() => setClearing(true)}
						>
							Quitar firmas y corregir
						</Button>
						<Dialog open={clearing} onClose={() => setClearing(false)} title="Quitar las firmas">
							{clearing && <ClearSignatures order={order} onClose={() => setClearing(false)} />}
						</Dialog>
					</div>
				)}
			{order.status === "closed" && (
				<Addenda id={id} addenda={detail.addenda} canWrite={canWrite} />
			)}
		</>
	);
}

/** Correcciones de una ronda cerrada: se agregan, nunca se reescribe lo firmado. */
function Addenda({
	id,
	addenda,
	canWrite,
}: {
	id: string;
	addenda: RoundDetail["addenda"];
	canWrite: boolean;
}) {
	const client = useQueryClient();
	const [open, setOpen] = useState(false);
	const [reason, setReason] = useState("");
	const [body, setBody] = useState("");
	const [error, setError] = useState<ApiProblem | null>(null);
	const [busy, setBusy] = useState(false);
	const close = () => {
		setOpen(false);
		setReason("");
		setBody("");
		setError(null);
	};
	return (
		<section aria-labelledby="adendas" className="surface flex flex-col gap-3 p-4 md:p-6">
			<h2 id="adendas" className="text-lg font-semibold">
				Adendas
			</h2>
			{addenda.length === 0 ? (
				<p className="text-sm text-graphite">Una ronda cerrada no se edita: se le agregan notas.</p>
			) : (
				<ul className="flex flex-col divide-y divide-rule">
					{addenda.map((a) => (
						<li key={a.id} className="py-3 text-sm">
							<p className="font-semibold">{a.reason}</p>
							<p className="whitespace-pre-line">{a.body}</p>
							<p className="text-xs text-graphite">
								{a.author} · {formatDateTime(a.signedAt)}
							</p>
						</li>
					))}
				</ul>
			)}
			{canWrite && (
				<div>
					<Button variant="secondary" size="field" onClick={() => setOpen(true)}>
						Agregar adenda
					</Button>
				</div>
			)}
			<Dialog open={open} onClose={close} title="Agregar adenda">
				<form
					className="flex flex-col gap-4"
					onSubmit={async (e) => {
						e.preventDefault();
						setBusy(true);
						setError(null);
						try {
							await api(`/rounds/${id}/addenda`, { method: "POST", body: { reason, body } });
							await client.invalidateQueries({ queryKey: ROUNDS_KEY });
							close();
						} catch (x) {
							if (x instanceof ApiProblem) setError(x);
						} finally {
							setBusy(false);
						}
					}}
				>
					<Field
						label="Motivo"
						size="field"
						value={reason}
						onChange={(e) => setReason(e.target.value)}
						error={error?.fieldError("reason")}
					/>
					<TextArea
						label="Corrección"
						size="field"
						rows={5}
						value={body}
						onChange={(e) => setBody(e.target.value)}
						error={error?.fieldError("body")}
					/>
					{error && !error.problem.errors && (
						<Message tone="fail" title={error.problem.title}>
							{error.problem.detail}
						</Message>
					)}
					<Button type="submit" size="field" disabled={busy}>
						Guardar adenda
					</Button>
				</form>
			</Dialog>
		</section>
	);
}
