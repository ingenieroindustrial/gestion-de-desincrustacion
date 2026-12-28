import { CheckCircleIcon, FloppyDiskIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { formatIsoDay } from "../../../shared/format.ts";
import { type RoundContent, roundGaps } from "../../../shared/round/schemas.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Message } from "../../ui/Message.tsx";
import { SkeletonList } from "../../ui/motion.tsx";
import { type RoundDetail, roundQuery } from "./api.ts";
import { errorFields, missingErrors } from "./form-model.ts";
import { MissingFields } from "./MissingFields.tsx";
import { RoundForm } from "./RoundForm.tsx";
import { type LocalRound, useLocalRound, useRoundEditor } from "./useRoundEditor.ts";

export interface QuickSaved {
	orderId: string;
	assetCode: string;
	queued: boolean;
	/** Lo que falta para poder firmarla. */
	gaps: string[];
}

/** Llenar la ronda sin salir de la lista (ADR 0045): estados, luminometría y baterías. */
export function QuickRound({ id, onSaved }: { id: string; onSaved: (saved: QuickSaved) => void }) {
	const detail = useQuery(roundQuery(id));
	const local = useLocalRound(id);
	if (detail.isError)
		return (
			<Message tone="fail" title="No se pudo abrir la ronda">
				{detail.error instanceof ApiProblem && detail.error.problem.code !== "network_error"
					? (detail.error.problem.detail ?? detail.error.problem.title)
					: "Ábrela una vez con señal para poder llenarla sin conexión."}
			</Message>
		);
	if (!detail.data || !local.data) return <SkeletonList label="Abriendo la ronda…" rows={2} />;
	return <QuickForm detail={detail.data} local={local.data} onSaved={onSaved} />;
}

function QuickForm({
	detail,
	local,
	onSaved,
}: {
	detail: RoundDetail;
	local: LocalRound;
	onSaved: (saved: QuickSaved) => void;
}) {
	const { order } = detail;
	const form = useRef<HTMLFormElement>(null);
	const { locked, done, dirty, busy, draft, errors, problem, saved, change, save } = useRoundEditor(
		{
			detail,
			local,
			onSaved: (result, content: RoundContent) =>
				onSaved({
					orderId: order.id,
					assetCode: order.assetCode,
					queued: result === "queued",
					gaps: roundGaps(content),
				}),
		},
	);
	if (locked)
		return (
			<Message title="Esta ronda ya tiene firmas">
				Para corregirla, abre la ronda completa y quita las firmas.
			</Message>
		);
	const shownErrors =
		saved !== null || Object.keys(errors).length > 0
			? { ...missingErrors(draft), ...errors }
			: errors;
	const submit = async () => {
		if ((await save(!done)) !== "invalid") return;
		window.requestAnimationFrame(() =>
			form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
		);
	};
	return (
		<form
			ref={form}
			noValidate
			aria-label={`Llenar la ronda de ${order.assetCode}`}
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				void submit();
			}}
		>
			<p className="tabular text-sm text-graphite">
				Visita del {formatIsoDay(draft.roundDate)}, de {draft.startTime} a {draft.endTime}. Si fue
				en otro momento, cámbialo en la ronda completa.
			</p>
			<RoundForm
				compact
				draft={draft}
				errors={shownErrors}
				rluLimit={detail.rluLimit}
				unitName={order.unitName}
				orderId={order.id}
				ownEquipment={detail.suggestions.equipment}
				areaEquipment={detail.suggestions.areaEquipment ?? []}
				onChange={change}
			/>
			{Object.keys(errors).length > 0 && (
				<Message tone="fail" title="No se guardó. Completa estos campos">
					<MissingFields label="Campos por corregir" items={errorFields(draft, errors)} />
				</Message>
			)}
			{problem && (
				<Message tone="fail" title={problem.problem.title}>
					{problem.problem.detail ??
						Object.values(problem.problem.errors ?? {})
							.flat()
							.join(" ")}
				</Message>
			)}
			<Button
				type="submit"
				size="field"
				icon={done ? <FloppyDiskIcon size={22} /> : <CheckCircleIcon size={22} />}
				disabled={busy || (done && !dirty)}
			>
				{busy ? "Guardando…" : done ? "Guardar ronda" : "Guardar como realizada"}
			</Button>
		</form>
	);
}
