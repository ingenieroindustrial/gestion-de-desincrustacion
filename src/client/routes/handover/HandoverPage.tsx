import {
	ArrowLeftIcon,
	CheckCircleIcon,
	FilePdfIcon,
	PenNibIcon,
	ProhibitIcon,
	SealCheckIcon,
	WifiSlashIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { hasAnyRole, shellFor } from "../../../shared/auth/roles.ts";
import { formatDateTime, formatIsoDay, formatRlu } from "../../../shared/format.ts";
import { DOCUMENT_TYPES, type Receiver } from "../../../shared/handover/schemas.ts";
import { uuidv7 } from "../../../shared/ids.ts";
import { WORK_ORDER_KIND_LABELS } from "../../../shared/schemas/scheduling.ts";
import { WORK_ORDER_STATUS_LABELS } from "../../../shared/work-order/states.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { QrCode } from "../../ui/QrCode.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { StatusTag } from "../../ui/StatusTag.tsx";
import { ChoiceChips, TextInput } from "../field/parts.tsx";
import {
	type Addendum,
	type HandoverDetail,
	handoverQuery,
	postWithKey,
	type SignResult,
} from "./api.ts";
import { type SignaturePadHandle, SignaturePad } from "./SignaturePad.tsx";

/** Entrega al servicio con firma del receptor, acta y adendas (§4.6, ADR 0023). */

type Step = "summary" | "receiver" | "sign";

function problemText(error: unknown) {
	return error instanceof ApiProblem
		? (error.problem.detail ?? error.problem.title)
		: "Intente de nuevo.";
}

function useOnline() {
	const [online, setOnline] = useState(() => navigator.onLine);
	useEffect(() => {
		const on = () => setOnline(true);
		const off = () => setOnline(false);
		window.addEventListener("online", on);
		window.addEventListener("offline", off);
		return () => {
			window.removeEventListener("online", on);
			window.removeEventListener("offline", off);
		};
	}, []);
	return online;
}

function Header({ detail, backTo }: { detail: HandoverDetail; backTo: "/campo" | "/seguimiento" }) {
	return (
		<header className="flex flex-col gap-2 border-b border-rule px-4 py-4 md:px-8">
			<Link
				to={backTo}
				className="inline-flex min-h-12 items-center gap-2 self-start font-semibold text-brand underline underline-offset-4"
			>
				<ArrowLeftIcon aria-hidden size={20} />
				{backTo === "/campo" ? "Mi turno" : "Seguimiento"}
			</Link>
			<p className="eyebrow">
				{detail.asset.site} · {detail.asset.floor} · {detail.asset.unit}
			</p>
			<h1 className="text-2xl font-semibold text-balance md:text-3xl">{detail.asset.name}</h1>
			<p className="text-graphite">
				{detail.asset.typeName} · <span className="font-mono">{detail.asset.code}</span> ·{" "}
				<span className="font-mono">{detail.order.code}</span>
			</p>
			<div className="flex flex-wrap items-center gap-3">
				<OrderStateBadge status={detail.order.status} />
				<span className="text-sm text-graphite">
					{WORK_ORDER_KIND_LABELS[detail.order.kind as keyof typeof WORK_ORDER_KIND_LABELS] ??
						detail.order.kind}{" "}
					· programada el {formatIsoDay(detail.order.scheduledDate)}
				</span>
			</div>
		</header>
	);
}

/** Lo que se hizo, en lenguaje del servicio: el receptor lo lee antes de firmar. */
function Summary({ detail }: { detail: HandoverDetail }) {
	const failingBefore = detail.attempts > 1;
	return (
		<div className="flex flex-col gap-6">
			<section aria-labelledby="ejecucion" className="flex flex-col gap-2">
				<h2 id="ejecucion" className="eyebrow">
					Desincrustación
				</h2>
				{detail.execution ? (
					<p>
						Registrada el {formatDateTime(detail.execution.capturedAt)} por{" "}
						{detail.execution.executedBy} (Biomédica).
						{detail.execution.notes && (
							<span className="block text-graphite">{detail.execution.notes}</span>
						)}
					</p>
				) : (
					<p className="text-graphite">Sin registro de ejecución.</p>
				)}
				{detail.photos.length > 0 && (
					<p className="text-sm text-graphite">
						{detail.photos.length === 1 ? "1 foto" : `${detail.photos.length} fotos`} del antes y el
						después en el registro.
					</p>
				)}
			</section>

			<section aria-labelledby="lecturas" className="flex flex-col gap-2">
				<h2 id="lecturas" className="eyebrow">
					Luminometría ATP
				</h2>
				<p className="text-sm text-graphite">
					{failingBefore
						? `Conforme en el intento ${detail.attempts}, después de ${detail.attempts - 1 === 1 ? "una relimpieza" : `${detail.attempts - 1} relimpiezas`}.`
						: "Conforme en la primera medición."}
				</p>
				<table className="w-full text-left">
					<caption className="sr-only">Lecturas del último intento</caption>
					<thead>
						<tr className="border-b border-ink text-xs font-semibold tracking-wide text-graphite uppercase">
							<th scope="col" className="py-2 pr-2">
								Punto
							</th>
							<th scope="col" className="py-2 pr-2 text-right">
								RLU
							</th>
							<th scope="col" className="py-2">
								Resultado
							</th>
						</tr>
					</thead>
					<tbody>
						{detail.readings.map((r) => (
							<tr key={`${r.attempt}-${r.checkpointId}`} className="border-b border-rule">
								<td className="py-2.5 pr-2">{r.checkpoint}</td>
								<td className="py-2.5 pr-2 text-right font-mono tabular-nums">
									{formatRlu(r.rlu)}
								</td>
								<td className="py-2.5">
									<StatusTag band={r.band} />
								</td>
							</tr>
						))}
					</tbody>
				</table>
				{detail.readings[0] && (
					<p className="text-xs text-graphite">
						Luminómetro <span className="font-mono">{detail.readings[0].luminometer}</span> · lote{" "}
						<span className="font-mono">{detail.readings[0].swabLot}</span> · midió{" "}
						{detail.readings[0].measuredBy}
					</p>
				)}
			</section>

			{detail.equipment.length > 0 && (
				<section aria-labelledby="equipos" className="flex flex-col gap-2">
					<h2 id="equipos" className="eyebrow">
						Equipos
					</h2>
					<ul className="flex flex-col">
						{detail.equipment.map((e) => (
							<li
								key={e.assetCode}
								className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-rule py-2.5"
							>
								<span>
									{e.name} <span className="font-mono text-sm text-graphite">{e.assetCode}</span>
								</span>
								<span className="text-sm">
									{e.physicalState} · {e.functionalState}
								</span>
							</li>
						))}
					</ul>
				</section>
			)}

			{detail.acceptance && (
				<Message tone="caution" title="Coordinación aceptó una no conformidad">
					{detail.acceptance.justification} ({detail.acceptance.acceptedBy},{" "}
					{formatDateTime(detail.acceptance.acceptedAt)})
				</Message>
			)}
			{detail.rejections.length > 0 && (
				<Message tone="info" title="Entregas rechazadas antes">
					<ul className="flex flex-col gap-1">
						{detail.rejections.map((r) => (
							<li key={r.signedAt}>
								{formatDateTime(r.signedAt)}: {r.reason}
							</li>
						))}
					</ul>
				</Message>
			)}
		</div>
	);
}

interface ReceiverDraft {
	kind: "user" | "external";
	userId: string;
	pin: string;
	fullName: string;
	documentType: string;
	documentNumber: string;
	jobTitle: string;
	unitName: string;
}

function receiverErrors(d: ReceiverDraft): Record<string, string> {
	const e: Record<string, string> = {};
	if (d.kind === "user") {
		if (!d.userId) e.userId = "Elija quién recibe.";
		if (!/^\d{4,6}$/.test(d.pin)) e.pin = "Escriba el PIN de 4 a 6 dígitos.";
	} else {
		if (d.fullName.trim().length < 5) e.fullName = "Escriba el nombre completo.";
		if (!d.documentType) e.documentType = "Elija el tipo de documento.";
		if (!/^[A-Za-z0-9]{4,20}$/.test(d.documentNumber.trim()))
			e.documentNumber = "De 4 a 20 letras o dígitos, sin puntos ni espacios.";
		if (d.jobTitle.trim().length < 2) e.jobTitle = "Escriba el cargo.";
		if (d.unitName.trim().length < 2) e.unitName = "Escriba el servicio.";
	}
	return e;
}

function toReceiver(d: ReceiverDraft): Receiver {
	return d.kind === "user"
		? { kind: "user", userId: d.userId, pin: d.pin }
		: {
				kind: "external",
				fullName: d.fullName.trim(),
				documentType: d.documentType as Receiver extends { documentType: infer T } ? T : never,
				documentNumber: d.documentNumber.trim(),
				jobTitle: d.jobTitle.trim(),
				unitName: d.unitName.trim(),
			};
}

function ReceiverStep({
	detail,
	draft,
	onChange,
	serverError,
	onBack,
	onNext,
}: {
	detail: HandoverDetail;
	draft: ReceiverDraft;
	onChange: (draft: ReceiverDraft) => void;
	serverError: string | null;
	onBack: () => void;
	onNext: () => void;
}) {
	const [shown, setShown] = useState(false);
	const errors = shown ? receiverErrors(draft) : {};
	const withPin = detail.receivers.filter((r) => r.hasPin);
	const withoutPin = detail.receivers.filter((r) => !r.hasPin);
	return (
		<div className="flex flex-col gap-6">
			<Segmented
				legend="¿Quién recibe?"
				size="field"
				value={draft.kind}
				onChange={(kind) => onChange({ ...draft, kind })}
				options={[
					{ value: "user", label: "Usuario con PIN" },
					{ value: "external", label: "Con documento" },
				]}
			/>
			{draft.kind === "user" ? (
				<>
					{withPin.length === 0 ? (
						<Message tone="caution" title="Nadie de este servicio tiene PIN">
							Identifique al receptor con su documento, o pídale que defina su PIN en «Perfil».
						</Message>
					) : (
						<ChoiceChips
							legend="Receptor"
							value={draft.userId}
							onChange={(userId) => onChange({ ...draft, userId })}
							error={errors.userId}
							options={withPin.map((r) => ({
								value: r.id,
								label: r.jobTitle ? `${r.fullName} · ${r.jobTitle}` : r.fullName,
							}))}
						/>
					)}
					{withoutPin.length > 0 && (
						<p className="text-sm text-graphite">
							Sin PIN todavía: {withoutPin.map((r) => r.fullName).join(", ")}.
						</p>
					)}
					<PinInput
						value={draft.pin}
						onChange={(pin) => onChange({ ...draft, pin })}
						error={errors.pin ?? serverError ?? undefined}
					/>
				</>
			) : (
				<>
					<TextInput
						label="Nombre completo"
						value={draft.fullName}
						onChange={(fullName) => onChange({ ...draft, fullName })}
						maxLength={120}
						error={errors.fullName}
					/>
					<ChoiceChips
						legend="Tipo de documento"
						value={draft.documentType}
						onChange={(documentType) => onChange({ ...draft, documentType })}
						error={errors.documentType}
						options={DOCUMENT_TYPES.map((d) => ({ value: d.value, label: d.label }))}
					/>
					<TextInput
						label="Número de documento"
						value={draft.documentNumber}
						onChange={(documentNumber) => onChange({ ...draft, documentNumber })}
						maxLength={20}
						error={errors.documentNumber}
					/>
					<TextInput
						label="Cargo"
						value={draft.jobTitle}
						onChange={(jobTitle) => onChange({ ...draft, jobTitle })}
						maxLength={80}
						error={errors.jobTitle}
					/>
					<TextInput
						label="Servicio"
						value={draft.unitName}
						onChange={(unitName) => onChange({ ...draft, unitName })}
						maxLength={80}
						error={errors.unitName ?? serverError ?? undefined}
					/>
				</>
			)}
			<div className="flex flex-col gap-3 sm:flex-row-reverse">
				<Button
					size="field"
					block
					onClick={() => {
						setShown(true);
						if (Object.keys(receiverErrors(draft)).length === 0) onNext();
					}}
				>
					Continuar a la firma
				</Button>
				<Button size="field" variant="secondary" block onClick={onBack}>
					Volver al resumen
				</Button>
			</div>
		</div>
	);
}

function PinInput({
	value,
	onChange,
	error,
}: {
	value: string;
	onChange: (value: string) => void;
	error?: string | undefined;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<label htmlFor="pin-receptor" className="text-base font-semibold">
				PIN del receptor
			</label>
			<p id="pin-ayuda" className="text-sm text-graphite">
				Gire el equipo hacia el receptor para que lo escriba él mismo.
			</p>
			<input
				id="pin-receptor"
				type="password"
				inputMode="numeric"
				autoComplete="off"
				pattern="[0-9]*"
				maxLength={6}
				value={value}
				onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? "pin-ayuda pin-error" : "pin-ayuda"}
				className={`min-h-14 w-48 rounded-sm border bg-paper-raised px-3 font-mono text-2xl tracking-[0.4em] focus:outline-none focus-visible:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)] ${error ? "border-2 border-fail" : "border-control"}`}
			/>
			{error && (
				<p id="pin-error" role="alert" className="text-sm font-semibold text-fail">
					{error}
				</p>
			)}
		</div>
	);
}

function SignStep({
	detail,
	receiverLabel,
	pending,
	error,
	onBack,
	onSign,
}: {
	detail: HandoverDetail;
	receiverLabel: string;
	pending: boolean;
	error: unknown;
	onBack: () => void;
	onSign: (signature: { svg: string; pngBase64: string }) => void;
}) {
	const pad = useRef<SignaturePadHandle>(null);
	const [hasInk, setHasInk] = useState(false);
	const [accepted, setAccepted] = useState(false);
	const [shown, setShown] = useState(false);
	const online = useOnline();
	return (
		<div className="flex flex-col gap-5">
			<section aria-labelledby="aceptacion" className="flex flex-col gap-3">
				<h2 id="aceptacion" className="eyebrow">
					Firma de {receiverLabel}
				</h2>
				<p className="text-lg text-pretty">{detail.policy.acceptanceText}</p>
				<details className="text-sm">
					<summary className="min-h-12 cursor-pointer py-3 font-semibold text-brand">
						Leer la {detail.policy.title.toLowerCase()} (versión {detail.policy.version})
					</summary>
					<div className="border-l-2 border-rule pl-3 whitespace-pre-line text-graphite">
						{detail.policy.body}
					</div>
				</details>
				{detail.policy.isExample && (
					<p className="text-sm font-semibold text-caution">
						Política de ejemplo: pendiente de validar con el área jurídica.
					</p>
				)}
				<label className="flex min-h-12 items-start gap-3 text-base">
					<input
						type="checkbox"
						checked={accepted}
						onChange={(e) => setAccepted(e.target.checked)}
						className="mt-1 size-6 shrink-0 accent-(--color-brand)"
					/>
					<span>El receptor leyó el resumen y acepta el texto anterior.</span>
				</label>
				{shown && !accepted && (
					<p role="alert" className="text-sm font-semibold text-fail">
						Marque la aceptación antes de firmar.
					</p>
				)}
			</section>
			<SignaturePad ref={pad} label="Firma del receptor" onInkChange={setHasInk} />
			{shown && !hasInk && (
				<p role="alert" className="text-sm font-semibold text-fail">
					Falta la firma. Firme sobre la línea.
				</p>
			)}
			{!online && (
				<Message tone="caution" title="Sin conexión">
					<span className="inline-flex items-center gap-1.5">
						<WifiSlashIcon aria-hidden size={16} />
						La firma necesita señal porque la hora y el resumen los fija el servidor. La orden queda
						lista para firmar apenas vuelva la conexión.
					</span>
				</Message>
			)}
			{error !== null && error !== undefined && (
				<Message tone="fail" title="No se pudo firmar">
					{problemText(error)}
				</Message>
			)}
			<div className="flex flex-col gap-3 sm:flex-row-reverse">
				<Button
					size="field"
					block
					disabled={pending || !online}
					icon={<PenNibIcon size={22} />}
					onClick={() => {
						setShown(true);
						const signature = pad.current?.export();
						if (!accepted || !signature) return;
						onSign(signature);
					}}
				>
					{pending ? "Firmando…" : "Firmar y cerrar la orden"}
				</Button>
				<Button size="field" variant="secondary" block onClick={onBack} disabled={pending}>
					Cambiar receptor
				</Button>
			</div>
		</div>
	);
}

function CertificatePanel({
	orderId,
	code,
	url,
	hash,
	signedAt,
	receiverName,
	ready,
}: {
	orderId: string;
	code: string;
	url: string;
	hash: string;
	signedAt: string;
	receiverName?: string;
	ready: boolean;
}) {
	return (
		<section
			aria-labelledby="acta"
			className="flex flex-col gap-4 rounded-lg border border-rule bg-paper-raised p-4 sm:flex-row sm:items-start"
		>
			<QrCode
				value={url}
				label={`Código QR de verificación del acta ${code}`}
				className="size-36 shrink-0"
			/>
			<div className="flex min-w-0 flex-col gap-2">
				<h2 id="acta" className="text-lg font-semibold">
					Acta de entrega
				</h2>
				<p className="text-sm text-graphite">
					Firmada el {formatDateTime(signedAt)}
					{receiverName ? ` por ${receiverName}` : ""}.
				</p>
				<p>
					Código de verificación{" "}
					<strong className="font-mono text-lg tracking-wide whitespace-nowrap">{code}</strong>
				</p>
				<p className="font-mono text-xs break-all text-graphite">SHA-256 {hash}</p>
				<div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
					<a
						href={`/api/v1/handover/orders/${orderId}/certificate.pdf`}
						target="_blank"
						rel="noopener"
						className={`${buttonClasses("primary", "field")} gap-3`}
					>
						<FilePdfIcon aria-hidden size={22} />
						{ready ? "Abrir el acta en PDF" : "Generar el acta en PDF"}
					</a>
					<Link
						to="/verificar/$code"
						params={{ code }}
						className={`${buttonClasses("secondary", "field")} gap-3`}
					>
						<SealCheckIcon aria-hidden size={22} />
						Ver la verificación pública
					</Link>
				</div>
				{!ready && (
					<p className="text-sm text-graphite">
						El PDF se está preparando. Si tarda, el botón lo genera de nuevo.
					</p>
				)}
			</div>
		</section>
	);
}

function AddendaSection({
	orderId,
	addenda,
	canWrite,
}: {
	orderId: string;
	addenda: Addendum[];
	canWrite: boolean;
}) {
	const queryClient = useQueryClient();
	const [reason, setReason] = useState("");
	const [body, setBody] = useState("");
	const [shown, setShown] = useState(false);
	const add = useMutation({
		mutationFn: () =>
			api<Addendum>(`/handover/orders/${orderId}/addenda`, {
				method: "POST",
				body: { reason: reason.trim(), body: body.trim() },
			}),
		onSuccess: async () => {
			setReason("");
			setBody("");
			setShown(false);
			await queryClient.invalidateQueries({ queryKey: ["handover", orderId] });
		},
	});
	const errors = {
		reason:
			shown && reason.trim().length < 5 ? "Escriba el motivo (mínimo 5 caracteres)." : undefined,
		body:
			shown && body.trim().length < 10
				? "Describa la corrección (mínimo 10 caracteres)."
				: undefined,
	};
	return (
		<section aria-labelledby="adendas" className="flex flex-col gap-3">
			<h2 id="adendas" className="eyebrow">
				Adendas
			</h2>
			{addenda.length === 0 ? (
				<p className="text-sm text-graphite">Sin adendas. El acta firmada no cambia.</p>
			) : (
				<ol className="flex flex-col">
					{addenda.map((a) => (
						<li key={a.id} className="border-b border-rule py-3">
							<p className="font-semibold">{a.reason}</p>
							<p className="whitespace-pre-line">{a.body}</p>
							<p className="text-sm text-graphite">
								{a.signedBy} · {formatDateTime(a.signedAt)}
							</p>
						</li>
					))}
				</ol>
			)}
			{canWrite && (
				<form
					className="flex flex-col gap-3"
					onSubmit={(e) => {
						e.preventDefault();
						setShown(true);
						if (errors.reason || errors.body || reason.trim().length < 5 || body.trim().length < 10)
							return;
						add.mutate();
					}}
				>
					<p className="text-sm text-graphite">
						Una adenda corrige o completa el registro sin tocar el acta ni su hash.
					</p>
					<TextInput
						label="Motivo"
						value={reason}
						onChange={setReason}
						maxLength={120}
						error={errors.reason}
					/>
					<TextInput
						label="Corrección"
						value={body}
						onChange={setBody}
						maxLength={2000}
						multiline
						error={errors.body}
					/>
					{add.error && (
						<Message tone="fail" title="No se guardó la adenda">
							{problemText(add.error)}
						</Message>
					)}
					<Button type="submit" size="field" variant="secondary" disabled={add.isPending}>
						{add.isPending ? "Guardando…" : "Agregar adenda"}
					</Button>
				</form>
			)}
		</section>
	);
}

function RejectDialog({
	orderId,
	open,
	onClose,
	onDone,
}: {
	orderId: string;
	open: boolean;
	onClose: () => void;
	onDone: () => void;
}) {
	const [reason, setReason] = useState("");
	const [name, setName] = useState("");
	const [shown, setShown] = useState(false);
	const key = useRef(uuidv7());
	const reject = useMutation({
		mutationFn: () =>
			postWithKey(
				`/handover/orders/${orderId}/reject`,
				{ reason: reason.trim(), receiverName: name.trim() || null },
				key.current,
			),
		onSuccess: onDone,
	});
	const error =
		shown && reason.trim().length < 10 ? "Explique el motivo (mínimo 10 caracteres)." : undefined;
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title="Rechazar la entrega"
			description="La orden vuelve a relimpieza y se miden de nuevo todos los puntos."
		>
			<form
				className="flex flex-col gap-4"
				onSubmit={(e) => {
					e.preventDefault();
					setShown(true);
					if (reason.trim().length < 10) return;
					reject.mutate();
				}}
			>
				<TextInput
					label="Motivo del rechazo"
					value={reason}
					onChange={setReason}
					maxLength={500}
					multiline
					error={error}
				/>
				<TextInput
					label="Quién rechaza"
					hint="Opcional"
					value={name}
					onChange={setName}
					maxLength={120}
				/>
				{reject.error && (
					<Message tone="fail" title="No se registró el rechazo">
						{problemText(reject.error)}
					</Message>
				)}
				<Button type="submit" size="field" variant="danger" disabled={reject.isPending}>
					{reject.isPending ? "Registrando…" : "Rechazar la entrega"}
				</Button>
			</form>
		</Dialog>
	);
}

const EMPTY_RECEIVER: ReceiverDraft = {
	kind: "user",
	userId: "",
	pin: "",
	fullName: "",
	documentType: "",
	documentNumber: "",
	jobTitle: "",
	unitName: "",
};

export function HandoverPage() {
	const { id } = useParams({ from: "/app/entrega/$id" });
	const session = useSession();
	const roles = rolesOf(session);
	const backTo = shellFor(roles) === "field" ? "/campo" : "/seguimiento";
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery(handoverQuery(id));
	const [step, setStep] = useState<Step>("summary");
	const [rejecting, setRejecting] = useState(false);
	const [rejected, setRejected] = useState(false);
	const [result, setResult] = useState<SignResult | null>(null);
	const [pinError, setPinError] = useState<string | null>(null);
	const [draft, setDraft] = useState<ReceiverDraft>(() => ({
		...EMPTY_RECEIVER,
		// Si quien abre la entrega es el receptor, se propone a sí mismo.
		userId: roles.includes("receiver") ? session.id : "",
	}));
	const key = useRef(uuidv7());
	const top = useRef<HTMLDivElement>(null);

	useEffect(() => {
		top.current?.scrollIntoView?.({ block: "start" });
	}, [step, result]);

	const sign = useMutation({
		mutationFn: (signature: { svg: string; pngBase64: string }) =>
			postWithKey<SignResult>(
				`/handover/orders/${id}/sign`,
				{
					receiver: toReceiver(draft),
					accepted: true,
					policyVersion: data?.policy.version,
					signatureSvg: signature.svg,
					signaturePngBase64: signature.pngBase64,
				},
				key.current,
			),
		onSuccess: async (r) => {
			setResult(r);
			await queryClient.invalidateQueries({ queryKey: ["field"] });
			await queryClient.invalidateQueries({ queryKey: ["handover"] });
		},
		onError: async (e) => {
			// Cada intento lleva su propia clave: corregir el PIN no repite la respuesta anterior.
			key.current = uuidv7();
			if (e instanceof ApiProblem) {
				const pin = e.fieldError("receiver.pin") ?? e.fieldError("receiver.userId");
				if (pin || e.code === "pin_locked" || e.code === "pin_not_set") {
					setPinError(pin ?? e.problem.detail ?? e.problem.title);
					setStep("receiver");
				}
				if (e.code === "policy_changed") await refetch();
			}
		},
	});

	if (isPending) return <p className="p-4 text-graphite">Cargando la entrega…</p>;
	if (error || !data) {
		return (
			<div className="p-4">
				<Message
					tone="fail"
					title="No se pudo abrir la entrega"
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

	const receiverLabel =
		draft.kind === "user"
			? (data.receivers.find((r) => r.id === draft.userId)?.fullName ?? "el receptor")
			: draft.fullName.trim() || "el receptor";
	const canAddend = hasAnyRole(roles, ["coordinator", "admin", "biomedical"]);

	let body;
	if (result) {
		body = (
			<div className="flex flex-col gap-5">
				<Message tone="ok" title="Entrega firmada y orden cerrada">
					El acta queda con la hora del servidor y su resumen criptográfico. Muéstrele al receptor
					el código para verificarla cuando quiera.
				</Message>
				<CertificatePanel
					orderId={id}
					code={result.verificationCode}
					url={result.verificationUrl}
					hash={result.payloadSha256}
					signedAt={result.signedAt}
					receiverName={receiverLabel}
					ready={result.certificateStatus === "ready"}
				/>
				<Link to={backTo} className={`${buttonClasses("secondary", "field")} gap-3`}>
					<CheckCircleIcon aria-hidden size={22} />
					{backTo === "/campo" ? "Volver a Mi turno" : "Volver a Seguimiento"}
				</Link>
			</div>
		);
	} else if (rejected) {
		body = (
			<div className="flex flex-col gap-5">
				<Message tone="caution" title="Entrega rechazada">
					La orden volvió a relimpieza. Biomédica registra la relimpieza y mide de nuevo todos los
					puntos.
				</Message>
				<Link to={backTo} className={buttonClasses("secondary", "field")}>
					{backTo === "/campo" ? "Volver a Mi turno" : "Volver a Seguimiento"}
				</Link>
			</div>
		);
	} else if (data.order.status === "closed") {
		body = (
			<div className="flex flex-col gap-8">
				{data.certificate && (
					<CertificatePanel
						orderId={id}
						code={data.certificate.code}
						url={data.certificate.verificationUrl}
						hash={data.certificate.payloadSha256}
						signedAt={data.certificate.signedAt}
						receiverName={data.certificate.receiverName}
						ready={data.certificate.status === "ready"}
					/>
				)}
				<AddendaSection orderId={id} addenda={data.addenda} canWrite={canAddend} />
				<Summary detail={data} />
			</div>
		);
	} else if (data.order.status !== "pending_handover") {
		body = (
			<Message title={`Estado: ${WORK_ORDER_STATUS_LABELS[data.order.status]}`}>
				Esta orden no está lista para entregar. Se entrega cuando la luminometría queda conforme.
			</Message>
		);
	} else if (step === "summary") {
		body = (
			<div className="flex flex-col gap-6">
				<Summary detail={data} />
				<div className="flex flex-col gap-3 sm:flex-row-reverse">
					<Button size="field" block onClick={() => setStep("receiver")}>
						Continuar con quien recibe
					</Button>
					<Button
						size="field"
						variant="secondary"
						block
						icon={<ProhibitIcon size={22} />}
						onClick={() => setRejecting(true)}
					>
						Rechazar la entrega
					</Button>
				</div>
				<RejectDialog
					orderId={id}
					open={rejecting}
					onClose={() => setRejecting(false)}
					onDone={async () => {
						setRejecting(false);
						setRejected(true);
						await queryClient.invalidateQueries({ queryKey: ["field"] });
						await queryClient.invalidateQueries({ queryKey: ["handover"] });
					}}
				/>
			</div>
		);
	} else if (step === "receiver") {
		body = (
			<ReceiverStep
				detail={data}
				draft={draft}
				onChange={(next) => {
					setPinError(null);
					setDraft(next);
				}}
				serverError={pinError}
				onBack={() => setStep("summary")}
				onNext={() => setStep("sign")}
			/>
		);
	} else {
		body = (
			<SignStep
				detail={data}
				receiverLabel={receiverLabel}
				pending={sign.isPending}
				error={sign.error && !pinError ? sign.error : null}
				onBack={() => setStep("receiver")}
				onSign={(signature) => sign.mutate(signature)}
			/>
		);
	}

	const stepLabel =
		data.order.status === "pending_handover" && !result && !rejected
			? {
					summary: "Paso 1 de 3 · Resumen",
					receiver: "Paso 2 de 3 · Receptor",
					sign: "Paso 3 de 3 · Firma",
				}[step]
			: null;

	return (
		<div ref={top} className="flex flex-col">
			<Header detail={data} backTo={backTo} />
			<div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 md:px-8">
				{stepLabel && (
					<p className="text-sm font-semibold text-graphite" aria-live="polite">
						{stepLabel}
					</p>
				)}
				{body}
			</div>
		</div>
	);
}
