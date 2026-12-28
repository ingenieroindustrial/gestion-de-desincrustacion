import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	type RoundContent,
	roundContentSchema,
	type RoundSave,
	type RoundSign,
} from "../../../shared/round/schemas.ts";
import { bogotaHhmm } from "../../../shared/schemas/work-orders.ts";
import { todayInBogota } from "../../../shared/work-order/overdue.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { ApiProblem } from "../../lib/api.ts";
import { dropDraft, loadDraft, saveDraft } from "../../offline/cache.ts";
import { openFieldDb, type OutboxEntry } from "../../offline/db.ts";
import { currentUserId, submit } from "../../offline/outbox.ts";
import { useOutbox } from "../../offline/useOutbox.ts";
import { ORDERS_KEY } from "../schedule/api.ts";
import { type RoundDetail, type RoundOrder, ROUNDS_KEY } from "./api.ts";
import {
	type DraftErrors,
	fingerprint,
	freshDraft,
	fromContent,
	parseDraft,
	type RoundDraft,
	withAreaEquipment,
} from "./form-model.ts";
import type { ShownSignature } from "./Signatures.tsx";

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

export interface LocalRound {
	draft: { value: RoundDraft; savedAt: string } | null;
	queued: RoundContent | null;
	doneOn: string | null;
}

/** Día en que se realizó, en hora de Bogotá. */
export const visitDay = (order: RoundOrder) =>
	order.doneAt ? todayInBogota(new Date(order.doneAt)) : null;

const newDraft = (detail: RoundDetail, local: LocalRound) =>
	freshDraft(
		detail,
		local.doneOn ?? visitDay(detail.order) ?? todayInBogota(),
		bogotaHhmm(detail.order.doneAt ?? new Date().toISOString()),
	);

/** Lo que hay en este dispositivo: borrador sin guardar y ronda en cola de envío. */
export const useLocalRound = (id: string) =>
	useQuery({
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

/** Quién puede llenar y firmar rondas; el servidor lo vuelve a validar. */
export function useCanFillRounds(): boolean {
	const roles = rolesOf(useSession());
	return roles.some((r) => r === "coordinator" || r === "biomedical" || r === "admin");
}

/**
 * Edición de una ronda: borrador, validación, guardado y cola sin señal. La usan la ronda completa
 * y el llenado desde la lista (ADR 0045), así que las dos escriben sobre la misma ronda.
 */
export function useRoundEditor({
	detail,
	local,
	onSaved,
}: {
	detail: RoundDetail;
	local: LocalRound;
	onSaved?: (result: "sent" | "queued", content: RoundContent) => void;
}) {
	const { order, round } = detail;
	const { id } = order;
	const client = useQueryClient();
	const canWrite = useCanFillRounds();
	const { entries } = useOutbox(id);
	const open = (content: RoundContent) => fromContent(content, detail.suggestions.areaEquipment);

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
	const locked =
		!canWrite || signatures.length > 0 || order.status === "closed" || order.status === "cancelled";
	// Los equipos que se suman cuentan como cambio sin guardar: no se firma algo que aún no está guardado.
	const withArea = (value: RoundDraft) =>
		locked ? value : withAreaEquipment(value, detail.suggestions);
	const initial = () => (saved ? withArea(open(saved)) : newDraft(detail, local));
	const [draft, setDraft] = useState<RoundDraft>(() =>
		local.draft?.value ? withArea(local.draft.value) : initial(),
	);
	const [base, setBase] = useState(() => (saved ? fingerprint(open(saved)) : ""));
	const [errors, setErrors] = useState<DraftErrors>({});
	const [notice, setNotice] = useState<"sent" | "queued" | null>(null);
	const [problem, setProblem] = useState<ApiProblem | null>(null);
	const [busy, setBusy] = useState(false);
	const touched = useRef(false);
	const dirty = fingerprint(draft) !== base;

	// Lo escrito queda en el dispositivo aunque se cierre la pantalla sin guardar.
	useEffect(() => {
		if (!touched.current || locked) return;
		const timer = window.setTimeout(() => void saveDraft(id, draft), 500);
		return () => window.clearTimeout(timer);
	}, [id, draft, locked]);

	// La ronda puede abrirse con una copia de antes de asociar los equipos y actualizarse enseguida:
	// mientras nadie haya escrito, toma los equipos nuevos.
	const areaKey = (detail.suggestions.areaEquipment ?? []).join("\n");
	const shownArea = useRef(areaKey);
	useEffect(() => {
		if (shownArea.current === areaKey) return;
		shownArea.current = areaKey;
		if (touched.current || locked) return;
		setDraft(local.draft ? withArea(local.draft.value) : initial());
	});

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
			return "invalid" as const;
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
			const next = open(parsed.content);
			setSaved(parsed.content);
			setDraft(next);
			setBase(fingerprint(next));
			setNotice(result);
			onSaved?.(result, parsed.content);
			void client.invalidateQueries({ queryKey: ROUNDS_KEY });
			void client.invalidateQueries({ queryKey: ORDERS_KEY });
		} catch (e) {
			if (!(e instanceof ApiProblem)) throw e;
			setProblem(e);
			return "failed" as const;
		} finally {
			setBusy(false);
		}
		return "saved" as const;
	};

	/** Vuelve a lo último guardado y olvida lo escrito en este dispositivo. */
	const discard = () => {
		touched.current = false;
		void dropDraft(id);
		setDraft(initial());
	};

	const waitingDone = entries.some(
		(e) =>
			e.state === "pending" &&
			(e.action === "done" || (e.action === "round" && (e.body as RoundSave).markDone === true)),
	);
	const done = order.status !== "scheduled" || waitingDone;

	return {
		canWrite,
		locked,
		done,
		dirty,
		busy,
		draft,
		errors,
		problem,
		notice,
		saved,
		signatures,
		change,
		save,
		discard,
	};
}
