import {
	ArrowLeftIcon,
	CheckCircleIcon,
	FloppyDiskIcon,
	PencilSimpleIcon,
	PrinterIcon,
} from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDateTime } from "../../../shared/format.ts";
import {
	type RoundContent,
	roundContentSchema,
	roundGaps,
	type RoundSave,
	type RoundSign,
} from "../../../shared/round/schemas.ts";
import { bogotaHhmm } from "../../../shared/schemas/work-orders.ts";
import { todayInBogota } from "../../../shared/work-order/overdue.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { dropDraft, loadDraft, saveDraft } from "../../offline/cache.ts";
import { openFieldDb, type OutboxEntry } from "../../offline/db.ts";
import { currentUserId, submit } from "../../offline/outbox.ts";
import { useOutbox } from "../../offline/useOutbox.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field, TextArea } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { DrawnCheck, SkeletonList } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { OutboxBar } from "../../ui/OutboxBar.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { ORDERS_KEY } from "../schedule/api.ts";
import { TeamTag } from "../schedule/filters.tsx";
import { type RoundDetail, type RoundOrder, ROUNDS_KEY, roundQuery } from "./api.ts";
import {
	type DraftErrors,
	fingerprint,
	freshDraft,
	fromContent,
	parseDraft,
	type RoundDraft,
} from "./form-model.ts";
import { READINGS_ID, RoundForm } from "./RoundForm.tsx";
import { RoundSheet } from "./RoundSheet.tsx";
import { RoundSummary } from "./RoundSummary.tsx";
import { ClearSignatures, type ShownSignature, Signatures } from "./Signatures.tsx";

/** Última ronda en cola de envío para esta orden, si la hay. */
const queuedRound = (entries: readonly OutboxEntry[]): RoundContent | null => {
	const entry = entries.findLast((e) => e.state === "pending" && e.action === "round");
	const parsed = entry && roundContentSchema.safeParse(entry.body);
	return parsed?.success ? parsed.data : null;
};

/** Día en que se marcó realizada, aunque la marca siga en cola: es la fecha de la ronda. */
const queuedDoneOn = (entries: readonly OutboxEntry[]): string | null => {
	const entry = entries.findLast((e) => e.state === "pending" && e.action === "done");
	if (!entry) return null;
	return (entry.body as { doneOn?: string }).doneOn ?? todayInBogota(new Date(entry.createdAt));
};

interface LocalRound {
	draft: { value: RoundDraft; savedAt: string } | null;
	queued: RoundContent | null;
	doneOn: string | null;
}

/** Día en que se realizó, en hora de Bogotá. */
const visitDay = (order: RoundOrder) =>
	order.doneAt ? todayInBogota(new Date(order.doneAt)) : null;

/** La hoja del servicio en el día de la visita; si sigue pendiente, solo esta ronda. */
const sheetOf = (order: RoundOrder) => {
	const day = visitDay(order);
	return day
		? {
				from: day,
				to: day,
				siteId: order.siteId,
				unitId: order.unitId,
				view: "sheets" as const,
			}
		: { ids: order.id };
};

const newDraft = (detail: RoundDetail, local: LocalRound) =>
	freshDraft(
		detail,
		local.doneOn ?? visitDay(detail.order) ?? todayInBogota(),
		bogotaHhmm(detail.order.doneAt ?? new Date().toISOString()),
	);

/** Ronda de una visita (ADR 0029): llenar, firmar y ver el informe. */
export function RoundPage({ id }: { id: string }) {
	const detail = useQuery(roundQuery(id));
	// Lo que hay en este dispositivo: borrador sin guardar y ronda en cola de envío.
	const local = useQuery({
		queryKey: ["round-local", id],
		queryFn: async () => {
			const userId = currentUserId();
			const [draft, entries] = await Promise.all([
				loadDraft<RoundDraft>(id),
				openFieldDb().then((db) => db.outbox.where("orderId").equals(id).sortBy("seq")),
			]);
			const mine = entries.filter((e) => e.userId === userId);
			return { draft, queued: queuedRound(mine), doneOn: queuedDoneOn(mine) };
		},
		networkMode: "always",
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: 0,
	});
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
						{detail.data?.round && (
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
								? "Esta ronda no está guardada en el dispositivo. Ábrala una vez con señal para poder llenarla sin conexión."
								: (detail.error.problem.detail ?? detail.error.problem.title)
							: "Intente de nuevo."}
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
	const client = useQueryClient();
	const roles = rolesOf(useSession());
	const canWrite = roles.some((r) => r === "coordinator" || r === "biomedical" || r === "admin");
	const { entries } = useOutbox(id);

	const signatures = useMemo<ShownSignature[]>(() => {
		const sent = round?.signatures ?? [];
		const waiting = entries.flatMap((e) => {
			if (e.state !== "pending" || e.action !== "signature") return [];
			const s = e.body as RoundSign;
			return sent.some((x) => x.role === s.role)
				? []
				: [
						{
							role: s.role,
							fullName: s.fullName,
							jobTitle: s.jobTitle ?? null,
							signatureSvg: s.signatureSvg,
							signedAt: s.signedAt,
							queued: true,
						},
					];
		});
		return [...sent, ...waiting];
	}, [round, entries]);

	const [saved, setSaved] = useState<RoundContent | null>(() => local.queued ?? round);
	const [draft, setDraft] = useState<RoundDraft>(
		() => local.draft?.value ?? (saved ? fromContent(saved) : newDraft(detail, local)),
	);
	const [base, setBase] = useState(() => (saved ? fingerprint(fromContent(saved)) : ""));
	const [errors, setErrors] = useState<DraftErrors>({});
	const [notice, setNotice] = useState<"sent" | "queued" | null>(null);
	const [problem, setProblem] = useState<ApiProblem | null>(null);
	const [busy, setBusy] = useState(false);
	const [clearing, setClearing] = useState(false);
	const errorRef = useRef<HTMLDivElement>(null);
	const touched = useRef(false);
	const dirty = fingerprint(draft) !== base;
	const locked =
		!canWrite || signatures.length > 0 || order.status === "closed" || order.status === "cancelled";

	// Desde el informe se llega a registrar la luminometría: la pantalla abre ahí.
	useEffect(() => {
		if (window.location.hash === `#${READINGS_ID}`)
			document.getElementById(READINGS_ID)?.scrollIntoView({ block: "start" });
	}, []);

	// Lo escrito queda en el dispositivo aunque se cierre la pantalla sin guardar.
	useEffect(() => {
		if (!touched.current || locked) return;
		const timer = window.setTimeout(() => void saveDraft(id, draft), 500);
		return () => window.clearTimeout(timer);
	}, [id, draft, locked]);

	const change = (patch: Partial<RoundDraft>) => {
		touched.current = true;
		setNotice(null);
		setDraft((d) => ({ ...d, ...patch }));
	};

	const save = async (markDone: boolean) => {
		setProblem(null);
		setNotice(null);
		const parsed = parseDraft(draft);
		if (!parsed.ok) {
			setErrors(parsed.errors);
			window.requestAnimationFrame(() => {
				const first = document.querySelector<HTMLElement>('#contenido [aria-invalid="true"]');
				(first ?? errorRef.current)?.focus();
			});
			return;
		}
		setErrors({});
		setBusy(true);
		try {
			const body: RoundSave = {
				...parsed.content,
				capturedAt: new Date().toISOString(),
				markDone,
			};
			const result = await submit({
				orderId: id,
				assetCode: order.assetCode,
				action: "round",
				label: markDone ? "Ronda y visita realizada" : "Ronda",
				path: `/rounds/${id}`,
				body,
			});
			touched.current = false;
			await dropDraft(id);
			const next = fromContent(parsed.content);
			setSaved(parsed.content);
			setDraft(next);
			setBase(fingerprint(next));
			setNotice(result);
			void client.invalidateQueries({ queryKey: ROUNDS_KEY });
			void client.invalidateQueries({ queryKey: ORDERS_KEY });
		} catch (e) {
			if (e instanceof ApiProblem) setProblem(e);
			else throw e;
		} finally {
			setBusy(false);
		}
	};

	const waitingDone = entries.some(
		(e) =>
			e.state === "pending" &&
			(e.action === "done" || (e.action === "round" && (e.body as RoundSave).markDone === true)),
	);
	const done = order.status !== "scheduled" || waitingDone;
	const content = saved;

	return (
		<>
			{order.status === "closed" && (
				<div className="rise flex items-center gap-4 rounded-lg border border-ok/40 bg-ok-wash p-4">
					<span className="text-ok">
						<DrawnCheck size={34} />
					</span>
					<p>
						<span className="block text-lg font-semibold">Ronda cerrada</span>
						<span className="text-sm">
							{order.closedAt && `Quedó firmada el ${formatDateTime(order.closedAt)}. `}
							{signatures.some((s) => s.role === "reviewed")
								? "Tiene las tres firmas."
								: "Falta la firma de quien revisa."}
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
							La llena Biomédica o Coordinación.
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
							title="Se recuperó lo que había escrito"
							action={
								<Button
									variant="secondary"
									onClick={() => {
										touched.current = false;
										void dropDraft(id);
										setDraft(saved ? fromContent(saved) : newDraft(detail, local));
									}}
								>
									Descartar y empezar de lo guardado
								</Button>
							}
						>
							Del {formatDateTime(local.draft.savedAt)}. Guarde para que lo vean los demás.
						</Message>
					)}
					<RoundForm
						draft={draft}
						errors={errors}
						rluLimit={detail.rluLimit}
						unitName={order.unitName}
						orderId={id}
						ownEquipment={detail.suggestions.equipment}
						onChange={change}
					/>
					<div ref={errorRef} tabIndex={-1} className="flex flex-col gap-3 empty:hidden">
						{Object.keys(errors).length > 0 && (
							<Message tone="fail" title="Revise los campos marcados">
								{[...new Set(Object.values(errors))].slice(0, 4).join(" ")}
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
								{notice === "queued" && "Se envía sola al volver la señal. "}
								{content && roundGaps(content).length > 0
									? "Ya está en el informe. Para firmarla, complete lo que falta."
									: "Ya puede firmarla."}
							</Message>
						)}
					</div>
					<div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-start">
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
					blockedBy={!locked && dirty && content ? "Guarde los cambios para poder firmar." : null}
				/>
			)}
			{canWrite && order.status === "done" && signatures.length < 3 && (
				<p className="text-sm">
					Si ese día hay más visitas de {order.unitName}, salen en la misma hoja y se firman juntas.{" "}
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
