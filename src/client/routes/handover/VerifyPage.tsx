import { SealCheckIcon, SealWarningIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useState } from "react";
import { PRODUCT_NAME } from "../../../shared/index.ts";
import { formatDateTime } from "../../../shared/format.ts";
import { normalizeVerificationCode } from "../../../shared/handover/verification.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Message } from "../../ui/Message.tsx";
import type { Verification } from "./api.ts";

/**
 * Verificación pública del acta (§4.6): se abre desde el QR sin iniciar sesión.
 * Confirma autenticidad, fecha y activo, sin datos personales.
 */
export function VerifyPage() {
	const { code } = useParams({ from: "/verificar/$code" });
	const normalized = normalizeVerificationCode(code);
	const { data, error, isPending } = useQuery({
		queryKey: ["verify", normalized],
		queryFn: () => api<Verification>(`/public/verify/${encodeURIComponent(normalized ?? code)}`),
		enabled: normalized !== null,
		retry: false,
	});
	const [typed, setTyped] = useState("");

	return (
		<div className="min-h-dvh bg-paper text-ink">
			<header className="border-b border-rule bg-paper-raised px-4 py-4 md:px-8">
				<p className="text-sm font-semibold text-brand">Medical · {PRODUCT_NAME}</p>
				<h1 className="text-2xl font-semibold">Verificación de acta de entrega</h1>
			</header>
			<main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 md:px-8">
				{normalized === null || error ? (
					<Message tone="fail" title="No encontramos esa acta">
						{error instanceof ApiProblem && error.code !== "certificate_not_found"
							? (error.problem.detail ?? error.problem.title)
							: "Revise el código. Si lo escribió a mano, compárelo con el que aparece bajo el QR del acta."}
					</Message>
				) : isPending ? (
					<p className="text-graphite">Verificando…</p>
				) : (
					<>
						<div
							role="status"
							className={`flex items-center gap-3 rounded-lg border-2 p-4 ${data.valid ? "border-ok bg-ok-wash" : "border-fail bg-fail-wash"}`}
						>
							{data.valid ? (
								<SealCheckIcon aria-hidden size={40} weight="fill" className="shrink-0 text-ok" />
							) : (
								<SealWarningIcon
									aria-hidden
									size={40}
									weight="fill"
									className="shrink-0 text-fail"
								/>
							)}
							<div>
								<p className="text-lg font-semibold">
									{data.valid ? "Acta auténtica" : "El acta no coincide con el registro"}
								</p>
								<p className="text-sm">
									{data.valid
										? "El contenido firmado coincide con el resumen criptográfico guardado."
										: "Comuníquese con la Coordinación de desincrustación de la clínica."}
								</p>
							</div>
						</div>
						<dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-3">
							<dt className="text-graphite">Código</dt>
							<dd className="font-mono">{data.verificationCode}</dd>
							<dt className="text-graphite">Activo</dt>
							<dd>
								{data.asset.name} <span className="font-mono text-graphite">{data.asset.code}</span>
							</dd>
							<dt className="text-graphite">Sede y servicio</dt>
							<dd>
								{data.asset.site} · {data.asset.unit}
							</dd>
							<dt className="text-graphite">Orden</dt>
							<dd className="font-mono">{data.workOrderCode}</dd>
							<dt className="text-graphite">Firmada</dt>
							<dd>{formatDateTime(data.signedAt)}</dd>
							<dt className="text-graphite">Receptor</dt>
							<dd>
								{data.receiverKind === "user"
									? "Personal de la clínica con PIN"
									: "Persona identificada con documento"}
							</dd>
							<dt className="text-graphite">Política de firma</dt>
							<dd>Versión {data.policyVersion}</dd>
							<dt className="text-graphite">Adendas</dt>
							<dd>
								{data.addenda.length === 0
									? "Ninguna"
									: data.addenda.map((a) => formatDateTime(a.signedAt)).join(" · ")}
							</dd>
							<dt className="text-graphite">SHA-256</dt>
							<dd className="font-mono text-xs break-all">{data.payloadSha256}</dd>
						</dl>
						<p className="text-sm text-graphite">
							Por privacidad, esta página no muestra el nombre ni el documento de quien recibió.
						</p>
					</>
				)}
				<form
					className="flex flex-col gap-2 border-t border-rule pt-6"
					onSubmit={(e) => {
						e.preventDefault();
						const next = normalizeVerificationCode(typed);
						if (next) window.location.assign(`/verificar/${next}`);
					}}
				>
					<label htmlFor="otro-codigo" className="font-semibold">
						Verificar otro código
					</label>
					<div className="flex gap-2">
						<input
							id="otro-codigo"
							value={typed}
							onChange={(e) => setTyped(e.target.value)}
							placeholder="XXXX-XXXX-XXXX"
							autoComplete="off"
							className="min-h-12 flex-1 rounded-sm border border-control bg-paper-raised px-3 font-mono uppercase focus:outline-none focus-visible:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)]"
						/>
						<Button type="submit" size="field">
							Verificar
						</Button>
					</div>
				</form>
			</main>
		</div>
	);
}
