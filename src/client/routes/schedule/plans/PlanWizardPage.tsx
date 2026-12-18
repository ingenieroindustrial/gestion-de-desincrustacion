import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
	formatInteger,
	formatIsoDay,
	formatMonth,
	formatPercent,
} from "../../../../shared/format.ts";
import { RISK_LEVEL_LABELS, RISK_LEVELS } from "../../../../shared/schemas/catalog-input.ts";
import { addDays } from "../../../../shared/schemas/work-orders.ts";
import {
	buildPlan,
	CONFLICT_KINDS,
	CONFLICT_LABELS,
	type SchedulePlanInput,
	schedulePlanSchema,
	writeBudget,
} from "../../../../shared/scheduling/plan.ts";
import {
	ISO_WEEKDAYS,
	type IsoWeekday,
	type Recurrence,
	WEEKDAY_LABELS,
} from "../../../../shared/scheduling/recurrence.ts";
import { queryClient } from "../../../auth/session.ts";
import { ApiProblem } from "../../../lib/api.ts";
import { Button, buttonClasses } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { Field } from "../../../ui/Field.tsx";
import { EmptyState, Message } from "../../../ui/Message.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { Checkbox, Select } from "../../../ui/Select.tsx";
import {
	type AssetType,
	type Crew,
	type Site,
	type Unit,
	useCatalogList,
} from "../../catalog/api.ts";
import { PageHeader } from "../../common/PageHeader.tsx";
import { ORDERS_KEY } from "../api.ts";
import {
	BATCHES_KEY,
	type Batch,
	type ConfirmProgress,
	confirmPlan,
	savePlan,
	usePlanContext,
} from "./api.ts";
import { LoadCalendar } from "./LoadCalendar.tsx";

const STEPS = ["Activos", "Recurrencia", "Reparto", "Previsualización"] as const;

interface Form {
	name: string;
	siteId: string;
	assetClass: "all" | "room" | "equipment";
	unitIds: string[];
	assetTypeIds: string[];
	riskLevels: (typeof RISK_LEVELS)[number][];
	recurrenceKind: Recurrence["kind"];
	everyDays: string;
	weekdays: IsoWeekday[];
	everyWeeks: string;
	monthDay: string;
	startsOn: string;
	endsOn: string;
	customWindow: boolean;
	windowStart: string;
	windowEnd: string;
	distributeByCrew: boolean;
}

/** Por defecto, el mes siguiente: los planes mensuales cuestan menos escrituras (ADR 0019). */
function initialForm(): Form {
	const today = new Date(Date.now() - 5 * 3_600_000);
	const y = today.getUTCFullYear();
	const m = today.getUTCMonth() + 1;
	const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
	const nextNext = addDays(`${next}-28`, 4).slice(0, 7);
	return {
		name: "",
		siteId: "",
		assetClass: "all",
		unitIds: [],
		assetTypeIds: [],
		riskLevels: [],
		recurrenceKind: "rules",
		everyDays: "15",
		weekdays: [1],
		everyWeeks: "1",
		monthDay: "1",
		startsOn: `${next}-01`,
		endsOn: addDays(`${nextNext}-01`, -1),
		customWindow: false,
		windowStart: "07:00",
		windowEnd: "19:00",
		distributeByCrew: true,
	};
}

function recurrenceOf(f: Form): Recurrence {
	switch (f.recurrenceKind) {
		case "rules":
			return { kind: "rules" };
		case "interval":
			return { kind: "interval", everyDays: Number(f.everyDays) };
		case "weekly":
			return { kind: "weekly", weekdays: f.weekdays, everyWeeks: Number(f.everyWeeks) };
		case "monthly":
			return { kind: "monthly", monthDay: Number(f.monthDay) };
	}
}

function toBody(f: Form): SchedulePlanInput {
	return {
		name: f.name,
		siteId: f.siteId,
		selection: {
			classes: f.assetClass === "all" ? ["room", "equipment"] : [f.assetClass],
			unitIds: f.unitIds,
			assetTypeIds: f.assetTypeIds,
			riskLevels: f.riskLevels,
		},
		recurrence: recurrenceOf(f),
		startsOn: f.startsOn,
		endsOn: f.endsOn,
		windowStart: f.customWindow ? f.windowStart : null,
		windowEnd: f.customWindow ? f.windowEnd : null,
		distributeByCrew: f.distributeByCrew,
	};
}

/** Errores del esquema compartido por campo; la ruta del error decide el paso. */
function validate(f: Form): Record<string, string> {
	const r = schedulePlanSchema.safeParse(toBody(f));
	if (r.success) return {};
	const out: Record<string, string> = {};
	for (const issue of r.error.issues) {
		const key =
			issue.path[0] === "recurrence"
				? `recurrence.${String(issue.path[1] ?? "")}`
				: String(issue.path[0]);
		out[key] ??= issue.message;
	}
	return out;
}
const STEP_FIELDS: string[][] = [
	["name", "siteId", "selection"],
	[
		"recurrence.everyDays",
		"recurrence.weekdays",
		"recurrence.everyWeeks",
		"recurrence.monthDay",
		"startsOn",
		"endsOn",
		"windowStart",
		"windowEnd",
	],
	[],
];

const toggle = <T,>(list: T[], value: T, on: boolean) =>
	on ? [...new Set([...list, value])] : list.filter((v) => v !== value);

/** Asistente de plan masivo (§4.2): activos, recurrencia, reparto y previsualización con conflictos. */
export function PlanWizardPage() {
	const [form, setForm] = useState<Form>(initialForm);
	const [step, setStep] = useState(0);
	const [showErrors, setShowErrors] = useState(false);
	const [saved, setSaved] = useState<{ key: string; id: string } | null>(null);
	const [saveError, setSaveError] = useState<string | null>(null);
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const errors = validate(form);
	const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
	const err = (key: string) => (showErrors ? errors[key] : undefined);

	const stepHasErrors = (i: number) => (STEP_FIELDS[i] ?? []).some((k) => errors[k]);
	const goTo = async (target: number) => {
		if (target > step) {
			for (let i = step; i < target; i++)
				if (stepHasErrors(i)) {
					setShowErrors(true);
					setStep(i);
					return;
				}
		}
		setShowErrors(false);
		if (target === 3) {
			const key = JSON.stringify(toBody(form));
			if (saved?.key !== key) {
				setSaveError(null);
				try {
					const plan = await savePlan(toBody(form));
					setSaved({ key, id: plan.id });
				} catch (e) {
					setSaveError(
						e instanceof ApiProblem
							? (e.problem.detail ?? e.problem.title)
							: "No se pudo guardar el plan.",
					);
					return;
				}
			}
		}
		setStep(target);
	};

	return (
		<>
			<PageHeader
				title="Plan masivo"
				eyebrow="Programación"
				actions={
					<Link to="/programacion/lotes" className={buttonClasses("quiet")}>
						Ver lotes
					</Link>
				}
			>
				Genere las órdenes de varios activos con una recurrencia y revise la carga antes de
				confirmar.
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				<Stepper step={step} onGo={(i) => void goTo(i)} />
				{step === 0 && <AssetsStep form={form} set={set} err={err} sites={sites.data ?? []} />}
				{step === 1 && <RecurrenceStep form={form} set={set} err={err} />}
				{step === 2 && <DistributionStep form={form} set={set} />}
				{step === 3 && saved && <PreviewStep planId={saved.id} onBack={() => setStep(2)} />}
				{saveError && (
					<Message tone="fail" title="No se pudo guardar el plan">
						{saveError}
					</Message>
				)}
				{step < 3 && (
					<div className="flex flex-wrap justify-between gap-3 border-t border-rule pt-4">
						<Button variant="secondary" disabled={step === 0} onClick={() => void goTo(step - 1)}>
							<ArrowLeftIcon aria-hidden="true" size={16} />
							Anterior
						</Button>
						<Button onClick={() => void goTo(step + 1)}>
							{step === 2 ? "Previsualizar" : "Siguiente"}
							<ArrowRightIcon aria-hidden="true" size={16} />
						</Button>
					</div>
				)}
			</div>
		</>
	);
}

function Stepper({ step, onGo }: { step: number; onGo: (i: number) => void }) {
	return (
		<nav aria-label="Pasos del plan">
			<ol className="grid grid-cols-2 gap-2 xl:grid-cols-4">
				{STEPS.map((label, i) => {
					const state = i < step ? "done" : i === step ? "current" : "todo";
					return (
						<li key={label}>
							<button
								type="button"
								onClick={() => onGo(i)}
								aria-current={state === "current" ? "step" : undefined}
								className={cx(
									"flex min-h-11 w-full items-center gap-2 rounded-sm border px-3 text-left text-sm",
									state === "current"
										? "border-ink bg-highlight font-semibold text-ink"
										: "border-rule bg-paper-raised text-graphite hover:text-ink",
								)}
							>
								<span
									className={cx(
										"inline-flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs",
										state === "done" ? "border-ok bg-ok text-paper" : "border-current",
									)}
								>
									{state === "done" ? (
										<CheckIcon aria-hidden="true" size={14} weight="bold" />
									) : (
										i + 1
									)}
								</span>
								<span>
									{label}
									{state === "done" && <span className="sr-only"> (completado)</span>}
								</span>
							</button>
						</li>
					);
				})}
			</ol>
		</nav>
	);
}

interface StepProps {
	form: Form;
	set: (patch: Partial<Form>) => void;
	err?: (key: string) => string | undefined;
}

function Section({
	title,
	children,
	hint,
}: {
	title: string;
	children: React.ReactNode;
	hint?: string;
}) {
	return (
		<section className="flex flex-col gap-3">
			<div>
				<h2 className="text-lg font-semibold">{title}</h2>
				{hint && <p className="text-sm text-graphite">{hint}</p>}
			</div>
			{children}
		</section>
	);
}

function CheckGroup({
	legend,
	hint,
	options,
	values,
	onChange,
}: {
	legend: string;
	hint: string;
	options: { value: string; label: string; hint?: string }[];
	values: string[];
	onChange: (values: string[]) => void;
}) {
	return (
		<fieldset className="flex flex-col gap-1">
			<legend className="text-sm font-semibold">{legend}</legend>
			<p className="text-xs text-graphite">{hint}</p>
			<div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
				{options.map((o) => (
					<Checkbox
						key={o.value}
						label={o.label}
						hint={o.hint}
						checked={values.includes(o.value)}
						onChange={(on) => onChange(toggle(values, o.value, on))}
					/>
				))}
			</div>
		</fieldset>
	);
}

function AssetsStep({ form, set, err, sites }: StepProps & { sites: Site[] }) {
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const types = useCatalogList<AssetType>("asset-types", "/catalog/asset-types");
	const siteUnits = (units.data ?? []).filter((u) => u.active && u.siteId === form.siteId);
	const classTypes = (types.data ?? []).filter(
		(t) => t.active && (form.assetClass === "all" || t.class === form.assetClass),
	);
	return (
		<div className="grid gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
			<Section title="Plan">
				<Field
					label="Nombre del plan"
					value={form.name}
					onChange={(e) => set({ name: e.target.value })}
					error={err?.("name")}
					hint="Por ejemplo: UCI Kennedy, enero."
				/>
				<Select
					label="Sede"
					placeholder="Elija la sede"
					value={form.siteId}
					onChange={(e) => set({ siteId: e.target.value, unitIds: [] })}
					options={sites.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))}
					error={err?.("siteId")}
				/>
				<Segmented
					legend="Clase de activo"
					value={form.assetClass}
					onChange={(assetClass) => set({ assetClass, assetTypeIds: [] })}
					options={[
						{ value: "all", label: "Todos" },
						{ value: "room", label: "Habitaciones" },
						{ value: "equipment", label: "Equipos" },
					]}
				/>
				<p className="text-xs text-graphite">
					Los equipos ubicados en una habitación no generan orden propia: se revisan en la orden de
					su habitación.
				</p>
			</Section>
			<Section
				title="Qué activos entran"
				hint="Sin marcar nada en un grupo, entran todos. Los grupos se combinan."
			>
				{err?.("selection") && (
					<Message tone="fail" title="Falta elegir activos">
						{err("selection")}
					</Message>
				)}
				{form.siteId ? (
					<>
						<CheckGroup
							legend="Servicios"
							hint={`${siteUnits.length} servicios en la sede.`}
							options={siteUnits.map((u) => ({
								value: u.id,
								label: u.name,
								hint: `${RISK_LEVEL_LABELS[u.riskLevel]} · ${u.windowStart} a ${u.windowEnd}`,
							}))}
							values={form.unitIds}
							onChange={(unitIds) => set({ unitIds })}
						/>
						<CheckGroup
							legend="Tipos de activo"
							hint="Cada tipo define los minutos estándar que suma a la carga."
							options={classTypes.map((t) => ({
								value: t.id,
								label: t.name,
								hint: `${t.standardMinutes} min`,
							}))}
							values={form.assetTypeIds}
							onChange={(assetTypeIds) => set({ assetTypeIds })}
						/>
						<CheckGroup
							legend="Nivel de riesgo del servicio"
							hint="Nivel de riesgo configurado en cada servicio."
							options={RISK_LEVELS.map((r) => ({ value: r, label: RISK_LEVEL_LABELS[r] }))}
							values={form.riskLevels}
							onChange={(riskLevels) => set({ riskLevels: riskLevels as Form["riskLevels"] })}
						/>
					</>
				) : (
					<EmptyState title="Elija primero la sede">
						Los servicios y las cuadrillas dependen de la sede.
					</EmptyState>
				)}
			</Section>
		</div>
	);
}

function RecurrenceStep({ form, set, err }: StepProps) {
	return (
		<div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
			<Section title="Recurrencia">
				<div className="overflow-x-auto">
					<Segmented
						legend="Cada cuánto"
						value={form.recurrenceKind}
						onChange={(recurrenceKind) => set({ recurrenceKind })}
						options={[
							{ value: "rules", label: "Frecuencia configurada" },
							{ value: "interval", label: "Cada N días" },
							{ value: "weekly", label: "Semanal" },
							{ value: "monthly", label: "Mensual" },
						]}
					/>
				</div>
				{form.recurrenceKind === "rules" && (
					<p className="text-sm text-graphite">
						Cada activo usa la frecuencia vigente para su tipo y su servicio. Los valores sembrados
						son de ejemplo y los define Calidad con el Comité de Infecciones.
					</p>
				)}
				{form.recurrenceKind === "interval" && (
					<Field
						label="Cada cuántos días"
						type="number"
						inputMode="numeric"
						min={1}
						max={365}
						suffix="días"
						className="max-w-48"
						value={form.everyDays}
						onChange={(e) => set({ everyDays: e.target.value })}
						error={err?.("recurrence.everyDays")}
						hint="El primer día de cada activo se reparte para no amontonar la carga."
					/>
				)}
				{form.recurrenceKind === "weekly" && (
					<>
						<CheckGroup
							legend="Días de la semana"
							hint="Si un día cae en domingo o festivo excluido, la orden pasa al siguiente día hábil."
							options={ISO_WEEKDAYS.map((d) => ({ value: String(d), label: WEEKDAY_LABELS[d] }))}
							values={form.weekdays.map(String)}
							onChange={(v) => set({ weekdays: v.map(Number) as IsoWeekday[] })}
						/>
						{err?.("recurrence.weekdays") && (
							<p role="alert" className="text-xs font-semibold text-fail">
								{err("recurrence.weekdays")}
							</p>
						)}
						<Field
							label="Cada cuántas semanas"
							type="number"
							inputMode="numeric"
							min={1}
							max={8}
							suffix="semanas"
							className="max-w-48"
							value={form.everyWeeks}
							onChange={(e) => set({ everyWeeks: e.target.value })}
							error={err?.("recurrence.everyWeeks")}
						/>
					</>
				)}
				{form.recurrenceKind === "monthly" && (
					<Field
						label="Día del mes"
						type="number"
						inputMode="numeric"
						min={1}
						max={28}
						className="max-w-48"
						value={form.monthDay}
						onChange={(e) => set({ monthDay: e.target.value })}
						error={err?.("recurrence.monthDay")}
						hint="Entre 1 y 28, para que exista en todos los meses."
					/>
				)}
			</Section>
			<Section
				title="Vigencia y ventana"
				hint="Recomendamos planes de un mes: cada orden gasta escrituras del cupo diario."
			>
				<div className="grid gap-4 sm:grid-cols-2">
					<Field
						label="Desde"
						type="date"
						value={form.startsOn}
						onChange={(e) => set({ startsOn: e.target.value })}
						error={err?.("startsOn")}
					/>
					<Field
						label="Hasta"
						type="date"
						value={form.endsOn}
						onChange={(e) => set({ endsOn: e.target.value })}
						error={err?.("endsOn")}
					/>
				</div>
				<Checkbox
					label="Usar otra ventana horaria"
					hint="Sin marcar, cada orden usa la ventana de su servicio."
					checked={form.customWindow}
					onChange={(customWindow) => set({ customWindow })}
				/>
				{form.customWindow && (
					<div className="grid gap-4 sm:grid-cols-2">
						<Field
							label="Hora de inicio"
							type="time"
							value={form.windowStart}
							onChange={(e) => set({ windowStart: e.target.value })}
							error={err?.("windowStart")}
						/>
						<Field
							label="Hora de fin"
							type="time"
							value={form.windowEnd}
							onChange={(e) => set({ windowEnd: e.target.value })}
							error={err?.("windowEnd")}
						/>
					</div>
				)}
			</Section>
		</div>
	);
}

function DistributionStep({ form, set }: StepProps) {
	const crews = useCatalogList<Crew>("crews", "/catalog/crews");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const siteCrews = (crews.data ?? []).filter((c) => c.active && c.siteId === form.siteId);
	const open = (units.data ?? []).filter(
		(u) => u.active && u.siteId === form.siteId && (!u.skipSundays || !u.skipHolidays),
	);
	return (
		<div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
			<Section title="Cuadrillas">
				<Checkbox
					label="Repartir entre las cuadrillas según su capacidad"
					hint="Cada día, la orden va a la cuadrilla con más minutos libres. Las órdenes nacen asignadas."
					checked={form.distributeByCrew}
					onChange={(distributeByCrew) => set({ distributeByCrew })}
				/>
				{siteCrews.length === 0 ? (
					<Message tone="caution" title="La sede no tiene cuadrillas activas">
						Las órdenes quedarán sin asignar y todos los días se verán sobrecargados.
					</Message>
				) : (
					<table className="w-full text-sm">
						<thead>
							<tr className="border-b border-rule text-left text-xs text-graphite">
								<th scope="col" className="py-1.5 font-semibold">
									Cuadrilla
								</th>
								<th scope="col" className="py-1.5 font-semibold">
									Días
								</th>
								<th scope="col" className="py-1.5 text-right font-semibold">
									Capacidad
								</th>
							</tr>
						</thead>
						<tbody>
							{siteCrews.map((c) => (
								<tr key={c.id} className="border-b border-rule">
									<td className="py-2">{c.name}</td>
									<td className="py-2 text-graphite">
										{c.workDays
											.split(",")
											.map((d) => WEEKDAY_LABELS[Number(d) as IsoWeekday]?.slice(0, 3))
											.join(" ")}
									</td>
									<td className="py-2 text-right tabular-nums">
										{formatInteger(c.capacityMinutes)} min
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</Section>
			<Section title="Domingos y festivos">
				<p className="text-sm text-graphite">
					Cada servicio decide si se programa en domingos y en festivos de Colombia (Ley Emiliani y
					Semana Santa). Una orden que cae en un día excluido pasa al siguiente día permitido. Los
					festivos del año se revisan en{" "}
					<Link to="/admin/configuracion/festivos">Configuración › Festivos</Link>.
				</p>
				{open.length > 0 && (
					<ul className="flex flex-col gap-1 text-sm">
						{open.map((u) => (
							<li key={u.id}>
								<span className="font-semibold">{u.name}</span>{" "}
								<span className="text-graphite">
									también programa{" "}
									{[!u.skipSundays && "domingos", !u.skipHolidays && "festivos"]
										.filter(Boolean)
										.join(" y ")}
								</span>
							</li>
						))}
					</ul>
				)}
			</Section>
		</div>
	);
}

function Stat({
	label,
	value,
	note,
	tone,
}: {
	label: string;
	value: string;
	note?: string;
	tone?: "fail" | "caution" | undefined;
}) {
	return (
		<div className="flex flex-col gap-0.5 rounded-md border border-rule bg-paper-raised px-4 py-3 shadow-(--shadow-raised)">
			<dt className="text-xs font-semibold text-graphite">{label}</dt>
			<dd
				className={cx(
					"text-2xl font-semibold tabular-nums",
					tone === "fail" && "text-fail",
					tone === "caution" && "text-caution",
				)}
			>
				{value}
			</dd>
			{note && <dd className="text-xs text-graphite">{note}</dd>}
		</div>
	);
}

function PreviewStep({ planId, onBack }: { planId: string; onBack: () => void }) {
	const ctx = usePlanContext(planId);
	const result = useMemo(
		() => (ctx.data ? buildPlan(ctx.data.plan, ctx.data.context) : null),
		[ctx.data],
	);
	const [progress, setProgress] = useState<ConfirmProgress>({
		batchId: null,
		done: [],
		months: [],
		current: null,
	});
	const [state, setState] = useState<"idle" | "running" | "failed" | "done">("idle");
	const [error, setError] = useState<string | null>(null);
	const [batch, setBatch] = useState<Batch | null>(null);

	if (ctx.isPending)
		return <p className="text-sm text-graphite">Calculando la previsualización…</p>;
	if (ctx.isError || !ctx.data || !result)
		return (
			<Message tone="fail" title="No se pudo calcular la previsualización">
				{ctx.error instanceof ApiProblem ? ctx.error.problem.detail : "Intente de nuevo."}
			</Message>
		);

	const { context, maxBatchWriteShare } = ctx.data;
	const budget = writeBudget(result.orders.length, maxBatchWriteShare);
	const overloaded = result.days.filter((d) => d.overloaded && d.plannedOrders > 0);
	const crews = new Map(context.crews.map((c) => [c.id, c]));
	const holidays = new Set(context.holidays);
	const eligible = new Set(result.orders.map((o) => o.assetId)).size;
	const byKind = CONFLICT_KINDS.map(
		(k) => [k, result.conflicts.filter((c) => c.kind === k).length] as const,
	).filter(([, n]) => n > 0);
	const crewTotals = [...crews.values()].map((c) => {
		const mine = result.orders.filter((o) => o.crewId === c.id);
		return { crew: c, orders: mine.length, minutes: mine.reduce((s, o) => s + o.minutes, 0) };
	});
	const unassigned = result.orders.filter((o) => o.crewId === null).length;

	const run = async () => {
		setState("running");
		setError(null);
		try {
			const b = await confirmPlan(planId, result.orders.length, progress, setProgress);
			setBatch(b);
			setState("done");
			void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
			void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
		} catch (e) {
			setError(
				e instanceof ApiProblem ? (e.problem.detail ?? e.problem.title) : "Falló la conexión.",
			);
			setState("failed");
		}
	};
	const discard = async () => {
		if (!progress.batchId) return;
		try {
			await fetch(`/api/v1/schedule-batches/${progress.batchId}/discard`, {
				method: "POST",
				credentials: "same-origin",
			});
		} finally {
			setProgress({ batchId: null, done: [], months: [], current: null });
			setState("idle");
			setError(null);
			void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
		}
	};

	return (
		<div className="flex flex-col gap-8">
			<dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
				<Stat
					label="Órdenes a crear"
					value={formatInteger(result.orders.length)}
					note={`${formatInteger(eligible)} activos`}
				/>
				<Stat
					label="Órdenes corridas"
					value={formatInteger(result.moved)}
					note="Caían en domingo o festivo excluido"
				/>
				<Stat
					label="Conflictos"
					value={formatInteger(result.conflicts.length)}
					tone={result.conflicts.length ? "caution" : undefined}
					note={result.conflicts.length ? "No generan orden" : "Ninguno"}
				/>
				<Stat
					label="Días con sobrecarga"
					value={formatInteger(overloaded.length)}
					tone={overloaded.length ? "fail" : undefined}
					note="Carga mayor que la capacidad"
				/>
				<Stat
					label="Escrituras en D1"
					value={formatInteger(budget.writes)}
					tone={budget.blocked ? "fail" : undefined}
					note={`${formatPercent(budget.writes / budget.quota)} del cupo diario`}
				/>
			</dl>

			{context.inRoomExcluded > 0 && (
				<Message
					title={`${formatInteger(context.inRoomExcluded)} equipos van en la orden de su habitación`}
				>
					Están ubicados en una habitación de la selección, así que no generan orden propia.
				</Message>
			)}
			{budget.blocked && (
				<Message tone="fail" title="El lote es demasiado grande">
					Escribiría unas {formatInteger(budget.writes)} filas y el máximo por lote es{" "}
					{formatInteger(budget.limit)} ({formatPercent(maxBatchWriteShare, 0)} del cupo diario).
					Acorte la vigencia o divida la selección.
				</Message>
			)}

			<Section
				title="Carga por día"
				hint="Minutos programados (los que ya existen más los del plan) frente a la capacidad de las cuadrillas que trabajan ese día."
			>
				<LoadCalendar days={result.days} holidays={holidays} />
			</Section>

			<div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
				<Section
					title="Conflictos"
					hint="Estos casos no generan orden. Revíselos antes de confirmar."
				>
					{result.conflicts.length === 0 ? (
						<p className="text-sm text-graphite">No hay conflictos.</p>
					) : (
						<>
							<ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
								{byKind.map(([k, n]) => (
									<li key={k}>
										<span className="font-semibold tabular-nums">{formatInteger(n)}</span>{" "}
										{CONFLICT_LABELS[k].toLowerCase()}
									</li>
								))}
							</ul>
							<div
								className="max-h-72 overflow-y-auto border-y border-rule"
								tabIndex={0}
								role="region"
								aria-label="Lista de conflictos"
							>
								<table className="w-full text-sm">
									<thead className="sticky top-0 bg-paper">
										<tr className="border-b border-rule text-left text-xs text-graphite">
											<th scope="col" className="py-1.5 font-semibold">
												Activo
											</th>
											<th scope="col" className="py-1.5 font-semibold">
												Fecha
											</th>
											<th scope="col" className="py-1.5 font-semibold">
												Motivo
											</th>
										</tr>
									</thead>
									<tbody>
										{result.conflicts.slice(0, 200).map((c) => (
											<tr
												key={`${c.assetId}-${c.date ?? ""}-${c.kind}`}
												className="border-b border-rule last:border-0"
											>
												<td className="py-1.5 font-mono">{c.assetCode}</td>
												<td className="py-1.5 tabular-nums">
													{c.date ? formatIsoDay(c.date) : "Todo el plan"}
												</td>
												<td className="py-1.5">{CONFLICT_LABELS[c.kind]}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
							{result.conflicts.length > 200 && (
								<p className="text-xs text-graphite">Se muestran los primeros 200.</p>
							)}
						</>
					)}
				</Section>
				<Section title="Reparto por cuadrilla">
					<table className="w-full text-sm">
						<thead>
							<tr className="border-b border-rule text-left text-xs text-graphite">
								<th scope="col" className="py-1.5 font-semibold">
									Cuadrilla
								</th>
								<th scope="col" className="py-1.5 text-right font-semibold">
									Órdenes
								</th>
								<th scope="col" className="py-1.5 text-right font-semibold">
									Minutos
								</th>
							</tr>
						</thead>
						<tbody>
							{crewTotals.map((t) => (
								<tr key={t.crew.id} className="border-b border-rule">
									<td className="py-2">{t.crew.name}</td>
									<td className="py-2 text-right tabular-nums">{formatInteger(t.orders)}</td>
									<td className="py-2 text-right tabular-nums">{formatInteger(t.minutes)}</td>
								</tr>
							))}
							{unassigned > 0 && (
								<tr className="border-b border-rule">
									<td className="py-2 text-graphite">Sin cuadrilla</td>
									<td className="py-2 text-right tabular-nums">{formatInteger(unassigned)}</td>
									<td className="py-2" />
								</tr>
							)}
						</tbody>
					</table>
				</Section>
			</div>

			<div className="flex flex-col gap-4 border-t border-rule pt-4">
				{state === "running" && (
					<div className="flex flex-col gap-2" aria-live="polite">
						<p className="text-sm font-semibold">
							Tramo {Math.min(progress.done.length + 1, progress.months.length || 1)} de{" "}
							{progress.months.length || "…"}
							{progress.current ? `: ${formatMonth(progress.current)}` : ""}
						</p>
						<progress
							className="h-2 w-full accent-brand"
							max={Math.max(progress.months.length, 1)}
							value={progress.done.length}
							aria-label="Tramos enviados"
						/>
						<p className="text-xs text-graphite">
							Las órdenes quedan ocultas hasta que llegue el último tramo; entonces aparecen todas a
							la vez.
						</p>
					</div>
				)}
				{state === "failed" && (
					<Message
						tone="fail"
						title="El lote no se activó"
						action={
							<div className="flex flex-wrap gap-2">
								<Button onClick={() => void run()}>Reintentar</Button>
								{progress.batchId && (
									<Button variant="secondary" onClick={() => void discard()}>
										Descartar lote
									</Button>
								)}
							</div>
						}
					>
						{error} Nada aparece en la programación hasta que todos los tramos lleguen.
						{progress.done.length > 0 &&
							` Se recibieron ${progress.done.length} de ${progress.months.length} tramos; al reintentar se envían solo los que faltan.`}
					</Message>
				)}
				{state === "done" && batch && (
					<Message
						tone="ok"
						title={`Se crearon ${formatInteger(batch.workOrderCount)} órdenes`}
						action={
							<div className="flex flex-wrap gap-2">
								<Link to="/programacion" className={buttonClasses("primary")}>
									Ver programación
								</Link>
								<Link to="/programacion/lotes" className={buttonClasses("secondary")}>
									Ver lotes
								</Link>
							</div>
						}
					>
						El lote quedó activo. Si algo no cuadra, puede deshacerlo desde Lotes mientras las
						órdenes no hayan empezado.
					</Message>
				)}
				{(state === "idle" || state === "running") && (
					<div className="flex flex-wrap justify-between gap-3">
						<Button variant="secondary" onClick={onBack} disabled={state === "running"}>
							<ArrowLeftIcon aria-hidden="true" size={16} />
							Ajustar el plan
						</Button>
						<Button
							onClick={() => void run()}
							disabled={state === "running" || budget.blocked || result.orders.length === 0}
						>
							{state === "running"
								? "Creando órdenes…"
								: `Confirmar y crear ${formatInteger(result.orders.length)} órdenes`}
						</Button>
					</div>
				)}
			</div>
		</div>
	);
}
