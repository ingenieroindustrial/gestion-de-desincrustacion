import { CheckCircleIcon, PenNibIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { formatIsoDay } from "../../../shared/format.ts";
import { dailyIncomplete, dailyRole, readyForReview } from "../../../shared/round/daily.ts";
import {
	roundGaps,
	SIGNATURE_ROLE_LABELS,
	SIGNATURE_ROLES,
	type SignatureRole,
} from "../../../shared/round/schemas.ts";
import { DEFAULT_ACCEPTANCE_TEXT } from "../../../shared/signature/schemas.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { roundQuery } from "./api.ts";
import type { SheetVisit } from "./RoundSheet.tsx";
import { SignForm, type SignTarget } from "./Signatures.tsx";

/**
 * Firmas de la hoja del día (ADR 0031): cada persona firma una vez y su firma queda en todas las
 * visitas de la hoja que aún no la tienen.
 */
export function DailySignatures({
	visits,
	place,
}: {
	visits: readonly SheetVisit[];
	/** El área de la hoja. */
	place: string;
}) {
	const [role, setRole] = useState<SignatureRole | null>(null);
	const [first] = visits;
	const incomplete = dailyIncomplete(visits);
	const signed = SIGNATURE_ROLES.every((r) => dailyRole(visits, r).unsigned.length === 0);
	// El texto de aceptación vigente llega con la ronda; solo se pide al abrir la firma.
	const detail = useQuery({ ...roundQuery(first?.order.id ?? ""), enabled: role !== null });
	if (!first) return null;
	const targets: SignTarget[] = role
		? dailyRole(visits, role).unsigned.flatMap((v) =>
				v.round ? [{ order: v.order, content: v.round }] : [],
			)
		: [];
	const title = `${place} · ${formatIsoDay(first.visitDate)}`;
	return (
		<section
			aria-label={`Firmas de ${title}`}
			className="surface flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-center"
		>
			<div className="min-w-60 flex-1">
				<h2 className="font-semibold">{title}</h2>
				<p className="text-sm text-graphite">{visits.map((v) => v.order.assetCode).join(", ")}</p>
				{!signed && incomplete.length === 0 && !readyForReview(visits) && (
					<p className="text-sm text-graphite">
						Quien revisa firma después de la entrega y el recibido.
					</p>
				)}
				{!signed && incomplete.length > 0 && (
					<div className="mt-2 text-sm">
						<p className="font-semibold text-caution">Todavía no se puede firmar. Falta:</p>
						<ul className="mt-1 flex flex-col gap-1">
							{incomplete.map((v) => (
								<li key={v.order.id}>
									<Link to="/ronda/$id" params={{ id: v.order.id }} className="font-semibold">
										{v.order.assetCode}
									</Link>
									: {v.round ? roundGaps(v.round).join(", ") : "llenar la ronda"}.
								</li>
							))}
						</ul>
					</div>
				)}
			</div>
			<ul className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
				{SIGNATURE_ROLES.map((r) => {
					const { unsigned } = dailyRole(visits, r);
					const label = SIGNATURE_ROLE_LABELS[r];
					return (
						<li key={r}>
							{unsigned.length === 0 ? (
								<span className="inline-flex min-h-12 items-center gap-1.5 px-2 text-sm font-semibold text-ok">
									<CheckCircleIcon aria-hidden="true" size={18} />
									{label}
								</span>
							) : (
								<Button
									variant="secondary"
									className="min-h-12 max-sm:w-full"
									icon={<PenNibIcon size={18} />}
									disabled={incomplete.length > 0 || (r === "reviewed" && !readyForReview(visits))}
									aria-label={`Firmar la hoja: ${label.toLowerCase()}`}
									onClick={() => setRole(r)}
								>
									{label}
								</Button>
							)}
						</li>
					);
				})}
			</ul>
			<Dialog
				open={role !== null}
				onClose={() => setRole(null)}
				title={role ? `Firma: ${SIGNATURE_ROLE_LABELS[role].toLowerCase()}` : ""}
				description={`${title} · ${targets.length} ${targets.length === 1 ? "visita" : "visitas"}`}
			>
				{role && detail.isPending && <p>Preparando la firma…</p>}
				{role && !detail.isPending && (
					<SignForm
						key={role}
						role={role}
						targets={targets}
						acceptanceText={detail.data?.policy?.acceptanceText ?? DEFAULT_ACCEPTANCE_TEXT}
						onDone={() => setRole(null)}
					/>
				)}
			</Dialog>
		</section>
	);
}
