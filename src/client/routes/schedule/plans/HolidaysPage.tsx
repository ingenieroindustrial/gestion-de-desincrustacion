import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { Role } from "../../../../shared/auth/roles.ts";
import { formatIsoDay } from "../../../../shared/format.ts";
import type { Holiday } from "../../../../shared/scheduling/holidays.ts";
import { isoWeekday, WEEKDAY_LABELS } from "../../../../shared/scheduling/recurrence.ts";
import { queryClient } from "../../../auth/session.ts";
import { api, ApiProblem } from "../../../lib/api.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { Field } from "../../../ui/Field.tsx";
import { Message } from "../../../ui/Message.tsx";
import { PageHeader } from "../../common/PageHeader.tsx";
import { useHolidays } from "./api.ts";

type Change =
	| { date: string; kind: "added" | "disabled"; name?: string }
	| { date: string; reset: true };

/**
 * Festivos de Colombia (§4.2): calculados con Ley Emiliani y Semana Santa; el
 * Administrador puede agregar un día o desactivar uno calculado.
 */
export function HolidaysPage({ roles }: { roles: Role[] }) {
	const canEdit = roles.includes("admin");
	const [year, setYear] = useState(() => new Date().getUTCFullYear() + 1);
	const holidays = useHolidays(year);
	const [date, setDate] = useState("");
	const [name, setName] = useState("");

	const mutation = useMutation({
		mutationFn: (c: Change) =>
			"reset" in c
				? api(`/holidays/${c.date}`, { method: "DELETE" })
				: api(`/holidays/${c.date}`, { method: "PUT", body: { kind: c.kind, name: c.name ?? "" } }),
		onSuccess: (_r, c) => {
			void queryClient.invalidateQueries({ queryKey: ["holidays"] });
			if ("kind" in c && c.kind === "added") {
				setDate("");
				setName("");
			}
		},
	});
	const problem = mutation.error instanceof ApiProblem ? mutation.error : null;

	return (
		<>
			<PageHeader title="Festivos" eyebrow="Configuración">
				Se calculan cada año con la Ley Emiliani y la Semana Santa. Los servicios que no programan
				en festivos los saltan en los planes masivos.
			</PageHeader>
			<div className="grid gap-8 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
				<section className="flex flex-col gap-3">
					<div className="flex items-center gap-2">
						<Button
							variant="quiet"
							onClick={() => setYear(year - 1)}
							aria-label={`Año ${year - 1}`}
						>
							<CaretLeftIcon aria-hidden="true" size={16} />
						</Button>
						<h2 className="text-lg font-semibold tabular-nums" aria-live="polite">
							{year}
						</h2>
						<Button
							variant="quiet"
							onClick={() => setYear(year + 1)}
							aria-label={`Año ${year + 1}`}
						>
							<CaretRightIcon aria-hidden="true" size={16} />
						</Button>
					</div>
					{holidays.isPending && <p className="text-sm text-graphite">Cargando festivos…</p>}
					<ul className="flex flex-col divide-y divide-rule border-y border-rule">
						{(holidays.data?.items ?? []).map((h) => (
							<HolidayRow
								key={h.date}
								h={h}
								canEdit={canEdit}
								busy={mutation.isPending}
								onChange={(c) => mutation.mutate(c)}
							/>
						))}
					</ul>
				</section>
				{canEdit && (
					<section className="flex flex-col gap-3">
						<h2 className="text-lg font-semibold">Agregar un día</h2>
						<p className="text-sm text-graphite">
							Para un día no laborable que el cálculo no conoce, como un decreto local.
						</p>
						<form
							className="flex flex-col gap-3"
							onSubmit={(e) => {
								e.preventDefault();
								mutation.mutate({ date, kind: "added", name });
							}}
						>
							<Field
								label="Fecha"
								type="date"
								value={date}
								onChange={(e) => setDate(e.target.value)}
								required
							/>
							<Field
								label="Nombre"
								value={name}
								onChange={(e) => setName(e.target.value)}
								error={problem?.fieldError("name")}
								maxLength={80}
							/>
							<Button type="submit" disabled={mutation.isPending || !date}>
								Agregar festivo
							</Button>
						</form>
						{problem && !problem.fieldError("name") && (
							<Message tone="fail" title={problem.problem.title}>
								{problem.problem.detail}
							</Message>
						)}
					</section>
				)}
			</div>
		</>
	);
}

function HolidayRow({
	h,
	canEdit,
	busy,
	onChange,
}: {
	h: Holiday;
	canEdit: boolean;
	busy: boolean;
	onChange: (c: Change) => void;
}) {
	return (
		<li className="flex items-center justify-between gap-3 py-2.5">
			<div className={cx("flex min-w-0 flex-col", h.disabled && "text-graphite")}>
				<span className={cx("font-semibold", h.disabled && "line-through")}>{h.name}</span>
				<span className="text-sm text-graphite tabular-nums">
					{WEEKDAY_LABELS[isoWeekday(h.date)]} {formatIsoDay(h.date)} ·{" "}
					{h.source === "added"
						? "Agregado"
						: h.disabled
							? "Desactivado: se programa ese día"
							: "Calculado"}
				</span>
			</div>
			{canEdit &&
				(h.source === "added" || h.disabled ? (
					<Button
						variant="quiet"
						disabled={busy}
						className="shrink-0"
						onClick={() => onChange({ date: h.date, reset: true })}
					>
						{h.source === "added" ? "Quitar" : "Volver a activar"}
					</Button>
				) : (
					<Button
						variant="quiet"
						disabled={busy}
						className="shrink-0"
						onClick={() => onChange({ date: h.date, kind: "disabled", name: h.name })}
					>
						Desactivar
					</Button>
				))}
		</li>
	);
}
