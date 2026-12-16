import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { formatInteger } from "../../../shared/format.ts";
import { BULK_ACTION_LABELS, type BulkRequest } from "../../../shared/schemas/work-orders.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Field } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Select } from "../../ui/Select.tsx";
import { type OrderItem, ORDERS_KEY, useAssignees } from "./api.ts";

type Action = BulkRequest["action"];

export interface BulkResult {
	applied: number;
	skipped: { id: string; code: string; message?: string }[];
}

/** Acciones masivas sobre la selección (§4.2). Lo que no se puede cambiar se informa, no se calla. */
export function BulkBar({
	ids,
	items,
	onDone,
	onClear,
}: {
	ids: string[];
	items: OrderItem[];
	onDone: (result: BulkResult) => void;
	onClear: () => void;
}) {
	const [action, setAction] = useState<Action>("reassign");
	const [crewId, setCrewId] = useState("");
	const [assigneeId, setAssigneeId] = useState("");
	const [days, setDays] = useState("1");
	const [windowStart, setWindowStart] = useState("");
	const [windowEnd, setWindowEnd] = useState("");
	const [reason, setReason] = useState("");
	const [result, setResult] = useState<BulkResult | null>(null);
	const assignees = useAssignees();
	const sites = new Set(items.filter((o) => ids.includes(o.id)).map((o) => o.siteId));
	const crews = (assignees.data?.crews ?? []).filter(
		(c) => sites.size !== 1 || sites.has(c.siteId),
	);
	const operators = (assignees.data?.operators ?? []).filter(
		(o) => !crewId || o.crewIds.includes(crewId),
	);

	const run = useMutation({
		mutationFn: () => {
			const body: Record<string, unknown> = { ids, action };
			if (action === "reassign")
				Object.assign(body, { crewId: crewId || null, assigneeId: assigneeId || null });
			if (action === "move") body.days = Number(days);
			if (action === "window") Object.assign(body, { windowStart, windowEnd });
			if (action === "cancel") body.reason = reason;
			return api<BulkResult>("/work-orders/bulk", { method: "POST", body });
		},
		onSuccess: (r) => {
			if (r.skipped.length === 0) onDone(r);
			else setResult(r);
			void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
		},
	});
	const error = run.error instanceof ApiProblem ? run.error : null;
	const fieldError = (name: string) => error?.fieldError(name);
	const n = formatInteger(ids.length);

	return (
		<section
			aria-label="Acciones masivas"
			className="flex flex-col gap-4 rounded-md border border-ink bg-paper p-4"
		>
			<div className="flex flex-wrap items-end justify-between gap-3">
				<p className="font-semibold">
					{n} {ids.length === 1 ? "orden seleccionada" : "órdenes seleccionadas"}
				</p>
				<Button variant="quiet" onClick={onClear}>
					Quitar selección
				</Button>
			</div>
			<form
				className="flex flex-wrap items-end gap-3"
				onSubmit={(e) => {
					e.preventDefault();
					setResult(null);
					run.mutate();
				}}
			>
				<Segmented
					legend="Acción"
					value={action}
					onChange={(a) => {
						setAction(a);
						run.reset();
						setResult(null);
					}}
					options={(Object.keys(BULK_ACTION_LABELS) as Action[]).map((a) => ({
						value: a,
						label: BULK_ACTION_LABELS[a],
					}))}
				/>
				{action === "reassign" && (
					<>
						<Select
							label="Cuadrilla"
							placeholder="Ninguna"
							options={crews.map((c) => ({ value: c.id, label: c.name }))}
							value={crewId}
							onChange={(e) => {
								setCrewId(e.target.value);
								setAssigneeId("");
							}}
							error={fieldError("crewId")}
						/>
						<Select
							label="Operario"
							placeholder="Ninguno"
							options={operators.map((o) => ({ value: o.id, label: o.fullName }))}
							value={assigneeId}
							onChange={(e) => setAssigneeId(e.target.value)}
							error={fieldError("assigneeId")}
						/>
					</>
				)}
				{action === "move" && (
					<Field
						label="Días"
						type="number"
						inputMode="numeric"
						hint="Negativo para adelantar."
						value={days}
						onChange={(e) => setDays(e.target.value)}
						error={fieldError("days")}
						className="w-36"
					/>
				)}
				{action === "window" && (
					<>
						<Field
							label="Desde"
							placeholder="HH:MM"
							className="w-28"
							value={windowStart}
							onChange={(e) => setWindowStart(e.target.value)}
							error={fieldError("windowStart")}
						/>
						<Field
							label="Hasta"
							placeholder="HH:MM"
							className="w-28"
							value={windowEnd}
							onChange={(e) => setWindowEnd(e.target.value)}
							error={fieldError("windowEnd")}
						/>
					</>
				)}
				{action === "cancel" && (
					<Field
						label="Motivo de la cancelación"
						value={reason}
						onChange={(e) => setReason(e.target.value)}
						error={fieldError("reason")}
						className="min-w-64 flex-1"
					/>
				)}
				<Button
					type="submit"
					variant={action === "cancel" ? "danger" : "primary"}
					disabled={run.isPending}
				>
					{action === "cancel" ? `Cancelar ${n}` : `Aplicar a ${n}`}
				</Button>
			</form>
			{action === "cancel" && (
				<p className="text-sm text-graphite">
					Cancelar no se puede deshacer. Mover, reasignar y cambiar la ventana sí, mientras la orden
					no empiece.
				</p>
			)}
			{error && !error.problem.errors && (
				<Message tone="fail" title={error.problem.title}>
					{error.problem.detail}
				</Message>
			)}
			{result && <BulkResultMessage result={result} />}
		</section>
	);
}

export function BulkResultMessage({ result }: { result: BulkResult }) {
	return (
		<Message
			tone={result.skipped.length ? "caution" : "ok"}
			title={`Se cambiaron ${formatInteger(result.applied)} ${result.applied === 1 ? "orden" : "órdenes"}`}
		>
			{result.skipped.length > 0 && (
				<>
					<p>{formatInteger(result.skipped.length)} no se cambiaron:</p>
					<ul className="mt-1 list-disc pl-5">
						{result.skipped.slice(0, 8).map((s) => (
							<li key={s.id}>
								{s.code || "—"}: {s.message}
							</li>
						))}
					</ul>
				</>
			)}
		</Message>
	);
}
