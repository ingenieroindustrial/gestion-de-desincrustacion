import { PenNibIcon, SignatureIcon } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { formatDateTime } from "../../../shared/format.ts";
import { normalizeText } from "../../../shared/catalog-import.ts";
import {
	type MissingField,
	type RoundContent,
	roundHashInput,
	roundSignSchema,
	SIGNATURE_ROLE_LABELS,
	SIGNATURE_ROLES,
	type SignatureRole,
	usesRegisteredSignature,
} from "../../../shared/round/schemas.ts";
import { canonicalJson, sha256Hex } from "../../../shared/signature/canonical.ts";
import { DEFAULT_ACCEPTANCE_TEXT } from "../../../shared/signature/schemas.ts";
import { useSession } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { submit } from "../../offline/outbox.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field, TextArea } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { DrawnCheck } from "../../ui/motion.tsx";
import { Checkbox, Select } from "../../ui/Select.tsx";
import { ORDERS_KEY } from "../schedule/api.ts";
import {
	type RoundOrder,
	type RoundSignature,
	ROUNDS_KEY,
	signatureSrc,
	signersQuery,
} from "./api.ts";
import { MissingFields } from "./MissingFields.tsx";
import { RoundSummary } from "./RoundSummary.tsx";
import { SignaturePad, type SignaturePadHandle } from "./SignaturePad.tsx";

export type ShownSignature = Pick<
	RoundSignature,
	"role" | "fullName" | "jobTitle" | "signatureSvg" | "signedAt"
> & { queued?: boolean };

const ROLE_HINTS: Record<SignatureRole, string> = {
	delivered: "Quien entrega el área.",
	received: "Quien recibe en el servicio.",
	reviewed: "Quien revisa la ronda, después de la entrega y el recibido.",
};

/** Las tres firmas del formato, cada una sobre el contenido exacto que la persona vio. */
export function Signatures({
	order,
	content,
	signatures,
	acceptanceText,
	canSign,
	missing,
	linked,
	unsaved,
}: {
	order: RoundOrder;
	/** Lo guardado; `null` si la ronda todavía no se guarda. */
	content: RoundContent | null;
	signatures: readonly ShownSignature[];
	acceptanceText: string | null;
	canSign: boolean;
	/** Campos que faltan para poder firmar. */
	missing: readonly MissingField[];
	/** El formulario está en pantalla: cada campo de la lista lleva a su lugar. */
	linked: boolean;
	/** Hay cambios sin guardar: se firma lo guardado, no lo que está en pantalla. */
	unsaved: boolean;
}) {
	const [role, setRole] = useState<SignatureRole | null>(null);
	// Se piden al abrir la ronda para poder firmar aunque después no haya señal.
	useQuery({ ...signersQuery, enabled: canSign });
	const toSave = content === null || unsaved;
	const blocked = toSave || missing.length > 0;
	const save = content === null ? "guarda la ronda" : "guarda los cambios";
	/** La revisión es posterior a las otras dos firmas. */
	const early = !(["delivered", "received"] as const).every((x) =>
		signatures.some((s) => s.role === x),
	);
	const total = missing.length === 1 ? "falta 1 campo" : `faltan ${missing.length} campos`;
	const pending = canSign && blocked && signatures.length < 3;
	return (
		<section aria-labelledby="firmas" className="flex flex-col gap-3">
			<div>
				<h2 id="firmas" className="text-lg font-semibold">
					Firmas
				</h2>
				{pending && missing.length === 0 && (
					<p className="text-sm text-graphite">Para firmar, {save}.</p>
				)}
			</div>
			{pending && missing.length > 0 && (
				<Message tone="caution" title={`Todavía no se puede firmar: ${total}`}>
					{linked && <p>Toca un campo para ir a él.{toSave && ` Al terminar, ${save}.`}</p>}
					<MissingFields label="Campos que faltan para firmar" items={missing} linked={linked} />
				</Message>
			)}
			<ul className="grid gap-3 md:grid-cols-3">
				{SIGNATURE_ROLES.map((r) => {
					const s = signatures.find((x) => x.role === r);
					return (
						<li
							key={r}
							className={cx(
								"surface flex min-h-44 flex-col gap-2 p-4",
								s && "border-ok/40",
								!s && "border-dashed! border-control! shadow-none!",
							)}
						>
							<h3 className="flex items-center justify-between gap-2 font-semibold">
								{SIGNATURE_ROLE_LABELS[r]}
								{s && (
									<span className="text-ok">
										<DrawnCheck size={22} />
									</span>
								)}
							</h3>
							{s ? (
								<>
									<img
										src={signatureSrc(s.signatureSvg)}
										alt={`Firma de ${s.fullName}`}
										className="rise h-20 w-full border-b border-dashed border-rule bg-white object-contain"
									/>
									<p className="text-sm">
										<span className="font-semibold">{s.fullName}</span>
										{s.jobTitle && ` · ${s.jobTitle}`}
										<span className="tabular block text-xs text-graphite">
											{s.queued ? "Por enviar" : formatDateTime(s.signedAt)}
										</span>
									</p>
								</>
							) : (
								<>
									<p className="flex-1 text-sm text-graphite">{ROLE_HINTS[r]}</p>
									{canSign && (
										<Button
											size="field"
											block
											variant={r === "reviewed" ? "secondary" : "primary"}
											icon={<PenNibIcon size={20} />}
											disabled={blocked || (r === "reviewed" && early)}
											aria-label={`Firmar: ${SIGNATURE_ROLE_LABELS[r].toLowerCase()}`}
											onClick={() => setRole(r)}
										>
											Firmar
										</Button>
									)}
								</>
							)}
						</li>
					);
				})}
			</ul>
			{content && (
				<Dialog
					open={role !== null}
					onClose={() => setRole(null)}
					title={role ? `Firma: ${SIGNATURE_ROLE_LABELS[role].toLowerCase()}` : ""}
					description={`${order.assetCode} · ${order.unitName}`}
				>
					{role && (
						<SignForm
							key={role}
							role={role}
							targets={[{ order, content }]}
							acceptanceText={acceptanceText ?? DEFAULT_ACCEPTANCE_TEXT}
							onDone={() => setRole(null)}
						/>
					)}
				</Dialog>
			)}
		</section>
	);
}

export interface SignTarget {
	order: RoundOrder;
	content: RoundContent;
}

export function SignForm({
	role,
	targets,
	acceptanceText,
	onDone,
}: {
	role: SignatureRole;
	/** Una ronda, o todas las de la hoja del día: se firma una vez y vale para cada una. */
	targets: readonly SignTarget[];
	acceptanceText: string;
	onDone: () => void;
}) {
	const client = useQueryClient();
	const session = useSession();
	// Quien entrega y quien revisa eligen su nombre. Sin firmas registradas, quien entrega firma a mano
	// (ADR 0048); en «Revisado por» solo firman las personas autorizadas (ADR 0052).
	const fromList = usesRegisteredSignature(role);
	const list = useQuery({ ...signersQuery, enabled: fromList });
	const signers = (fromList ? (list.data?.items ?? []) : []).filter(
		(s) => role !== "reviewed" || s.canReview,
	);
	const [chosen, setChosen] = useState<string | null>(null);
	const own =
		role === "delivered"
			? signers.find((s) => normalizeText(s.fullName) === normalizeText(session.fullName))
			: undefined;
	const signer = signers.find((s) => s.id === (chosen ?? own?.id));
	const pad = useRef<SignaturePadHandle>(null);
	const [fullName, setFullName] = useState(role === "delivered" ? session.fullName : "");
	const [jobTitle, setJobTitle] = useState("");
	const [accepted, setAccepted] = useState(false);
	const [hasInk, setHasInk] = useState(false);
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [problem, setProblem] = useState<{ title: string; detail?: string | undefined } | null>(
		null,
	);
	const [busy, setBusy] = useState(false);

	const refresh = () =>
		Promise.all([
			client.invalidateQueries({ queryKey: ROUNDS_KEY }),
			client.invalidateQueries({ queryKey: ORDERS_KEY }),
		]);

	const sign = async () => {
		setProblem(null);
		if (signers.length > 0 && !signer) {
			setErrors({ signerId: "Elige el nombre de quien firma." });
			return;
		}
		const parsed = roundSignSchema.omit({ contentSha256: true }).safeParse({
			role,
			...(signer
				? {
						fullName: signer.fullName,
						jobTitle: signer.jobTitle,
						signatureSvg: signer.signatureSvg,
						signerId: signer.id,
						accepted: true,
					}
				: {
						fullName,
						jobTitle,
						signatureSvg: pad.current?.export()?.svg ?? "",
						accepted,
					}),
			signedAt: new Date().toISOString(),
		});
		const next: Record<string, string> = {};
		if (!parsed.success)
			for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
		if (!signer && !hasInk) next.signatureSvg = "Firma en el recuadro.";
		setErrors(next);
		if (!parsed.success || Object.keys(next).length > 0) return;
		setBusy(true);
		try {
			// Cada ronda guarda la huella de su propio contenido. Si una falla, las anteriores quedan
			// firmadas y el reintento sigue con las que faltan.
			for (const { order, content } of targets)
				await submit({
					orderId: order.id,
					assetCode: order.assetCode,
					action: "signature",
					label: `Firma de ${SIGNATURE_ROLE_LABELS[role].toLowerCase()}`,
					path: `/rounds/${order.id}/signatures`,
					body: {
						...parsed.data,
						contentSha256: await sha256Hex(canonicalJson(roundHashInput(order.code, content))),
					},
				});
			await refresh();
			onDone();
		} catch (e) {
			setProblem(
				e instanceof ApiProblem
					? { title: e.problem.title, detail: e.problem.detail }
					: { title: "No se pudo guardar la firma", detail: "Intenta de nuevo." },
			);
			if (targets.length > 1) await refresh();
		} finally {
			setBusy(false);
		}
	};

	if (fromList && list.isPending) return <p role="status">Cargando las firmas…</p>;
	if (role === "reviewed" && signers.length === 0)
		return (
			<Message tone="caution" title="No hay personas autorizadas para revisar">
				El Administrador las marca en Configuración › Firmas. Si ya lo hizo, conéctate a internet y
				abre la firma de nuevo.
			</Message>
		);
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				void sign();
			}}
		>
			<details className="surface group p-4" open={role !== "delivered"}>
				<summary className="min-h-8 cursor-pointer font-semibold">Lo que vas a firmar</summary>
				<div className="flex flex-col gap-6 pt-3">
					{targets.map(({ order, content }) => (
						<div key={order.id} className="flex flex-col gap-2">
							{targets.length > 1 && (
								<h3 className="font-semibold">
									{order.assetCode} · {order.assetName}
								</h3>
							)}
							<RoundSummary order={order} round={content} />
						</div>
					))}
				</div>
			</details>
			{signers.length > 0 ? (
				<>
					<Select
						label={role === "reviewed" ? "Nombre de quien revisa" : "Nombre del biomédico"}
						size="field"
						placeholder="Elige el nombre"
						options={signers.map((s) => ({ value: s.id, label: s.fullName }))}
						value={signer?.id ?? ""}
						onChange={(e) => {
							setChosen(e.target.value);
							setErrors({});
						}}
						error={errors.signerId}
					/>
					{signer && (
						<div className="rise flex flex-col gap-2">
							<img
								src={signatureSrc(signer.signatureSvg)}
								alt={`Firma de ${signer.fullName}`}
								className="h-32 w-full rounded-md border border-rule bg-white object-contain p-3"
							/>
							{signer.jobTitle && <p className="text-sm text-graphite">{signer.jobTitle}</p>}
						</div>
					)}
					<p className="text-sm">
						<span className="font-semibold">Al tocar Firmar, declaro:</span> {acceptanceText}
					</p>
				</>
			) : (
				<>
					{fromList && (
						<Message title="No hay firmas registradas en este dispositivo">
							Firma a mano. El Administrador carga las firmas de los biomédicos en Configuración.
						</Message>
					)}
					<Field
						label="Nombre completo"
						size="field"
						autoComplete="off"
						value={fullName}
						onChange={(e) => setFullName(e.target.value)}
						error={errors.fullName}
					/>
					<Field
						label="Cargo (opcional)"
						size="field"
						autoComplete="off"
						value={jobTitle}
						onChange={(e) => setJobTitle(e.target.value)}
						error={errors.jobTitle}
					/>
					<div className="flex flex-col gap-1.5">
						<p className="font-semibold">Firma</p>
						<SignaturePad
							ref={pad}
							label={`Firma de ${SIGNATURE_ROLE_LABELS[role].toLowerCase()}`}
							onInkChange={setHasInk}
						/>
						{errors.signatureSvg && (
							<p role="alert" className="text-xs font-semibold text-fail">
								{errors.signatureSvg}
							</p>
						)}
					</div>
					<div>
						<Checkbox label={acceptanceText} checked={accepted} onChange={setAccepted} />
						{errors.accepted && (
							<p role="alert" className="text-xs font-semibold text-fail">
								{errors.accepted}
							</p>
						)}
					</div>
				</>
			)}
			{problem && (
				<Message tone="fail" title={problem.title}>
					{problem.detail}
				</Message>
			)}
			<Button type="submit" size="field" block icon={<SignatureIcon size={22} />} disabled={busy}>
				{busy ? "Guardando…" : "Firmar"}
			</Button>
		</form>
	);
}

/** Quitar firmas para corregir: queda en la bitácora quién y por qué. */
export function ClearSignatures({ order, onClose }: { order: RoundOrder; onClose: () => void }) {
	const client = useQueryClient();
	const [reason, setReason] = useState("");
	const [error, setError] = useState<ApiProblem | null>(null);
	const [busy, setBusy] = useState(false);
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={async (e) => {
				e.preventDefault();
				setBusy(true);
				setError(null);
				try {
					await api(`/rounds/${order.id}/signatures/clear`, { method: "POST", body: { reason } });
					await client.invalidateQueries({ queryKey: ROUNDS_KEY });
					void client.invalidateQueries({ queryKey: ORDERS_KEY });
					onClose();
				} catch (x) {
					if (x instanceof ApiProblem) setError(x);
				} finally {
					setBusy(false);
				}
			}}
		>
			<p className="text-sm">
				La ronda vuelve a quedar editable y hay que firmarla de nuevo. Las firmas anteriores se
				conservan anuladas en la bitácora.
			</p>
			<TextArea
				label="Motivo"
				size="field"
				value={reason}
				onChange={(e) => setReason(e.target.value)}
				error={error?.fieldError("reason")}
			/>
			{error && !error.problem.errors && (
				<Message tone="fail" title={error.problem.title}>
					{error.problem.detail}
				</Message>
			)}
			<Button type="submit" size="field" variant="danger" disabled={busy}>
				Quitar firmas
			</Button>
		</form>
	);
}
