import { ClockIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import {
	EQUIPMENT_STATE_LABELS,
	EQUIPMENT_STATES,
	suggestMeets,
} from "../../../shared/round/schemas.ts";
import { areaEquipmentOf } from "../../../shared/round/area-equipment.ts";
import { outsideWorkHours, WORK_HOURS_TEXT } from "../../../shared/round/hours.ts";
import { bogotaHhmm } from "../../../shared/schemas/work-orders.ts";
import { formatIsoDay, formatRlu } from "../../../shared/format.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Field, TextArea } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { step } from "../../ui/motion.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Select } from "../../ui/Select.tsx";
import { dayEquipmentQuery, type RoundDetail } from "./api.ts";
import {
	addEquipment,
	type DraftErrors,
	type EquipmentDraft,
	needsThird,
	newReading,
	type ReadingDraft,
	removeEquipment,
	type RoundDraft,
} from "./form-model.ts";

const STATE_OPTIONS = EQUIPMENT_STATES.map((s) => ({
	value: s,
	label: EQUIPMENT_STATE_LABELS[s],
}));
const MEETS_OPTIONS = [
	{ value: "yes", label: "Cumple" },
	{ value: "no", label: "No cumple" },
] as const;
const asChoice = (v: boolean | null) => (v === null ? null : v ? "yes" : "no");

/** Ancla de la luminometría: el informe abre la ronda directo aquí. */
export const READINGS_ID = "luminometria";

function Section({
	title,
	hint,
	index,
	id,
	compact = false,
	children,
}: {
	id?: string | undefined;
	compact?: boolean;
	title: string;
	hint?: ReactNode;
	index: number;
	children: ReactNode;
}) {
	const Heading = compact ? "h3" : "h2";
	return (
		<section
			id={id}
			className={cx(
				"flex scroll-mt-20 flex-col gap-4",
				compact ? "border-t border-rule pt-4" : "rise surface p-4 md:p-6",
			)}
			style={step(index * 2)}
			aria-label={title}
		>
			<div>
				<Heading className="text-lg font-semibold">{title}</Heading>
				{hint && <p className="text-sm text-graphite">{hint}</p>}
			</div>
			{children}
		</section>
	);
}

function TimeField({
	label,
	value,
	onChange,
	error,
	"data-field": field,
}: {
	label: string;
	value: string;
	onChange: (v: string) => void;
	error?: string | undefined;
	"data-field": string;
}) {
	return (
		<div className="flex items-end gap-2">
			<Field
				label={label}
				type="time"
				size="field"
				className="min-w-0 flex-1"
				value={value}
				onChange={(e) => onChange(e.target.value)}
				error={error}
				data-field={field}
			/>
			<Button
				variant="secondary"
				size="field"
				className="px-3! text-base!"
				icon={<ClockIcon size={20} />}
				onClick={() => onChange(bogotaHhmm(new Date().toISOString()))}
			>
				Ahora<span className="sr-only">: {label.toLowerCase()}</span>
			</Button>
		</div>
	);
}

/**
 * Agregar un equipo a la ronda: los asociados al área, las veces que haga falta (ADR 0048), los que el
 * catálogo ubica en ella y los realizados ese mismo día. No se escribe a mano (ADR 0035).
 */
function AddEquipment({
	orderId,
	date,
	own,
	area,
	present,
	onAdd,
}: {
	orderId: string;
	date: string;
	own: RoundDetail["suggestions"]["equipment"];
	area: readonly string[];
	present: readonly EquipmentDraft[];
	onAdd: (name: string, source: string) => void;
}) {
	const [chosen, setChosen] = useState("");
	const day = useQuery(dayEquipmentQuery(orderId, date));
	const idOf = (e: { name: string; serial: string | null }) => `${e.serial ?? ""}|${e.name}`;
	const options = [
		...own
			.filter((e) => e.serial || !area.includes(e.name))
			.map((e) => ({
				...e,
				label: [e.serial, e.name, "de esta visita"].filter(Boolean).join(" · "),
			})),
		...area.map((name) => ({ name, serial: null, label: `${name} · de esta área` })),
		...(day.data?.items ?? []).map((e) => ({
			...e,
			label: `${e.code} · ${e.name} · ${e.unitName}`,
		})),
	];
	const added = new Set(present.map((e) => e.source));
	const units = (name: string, list: readonly { name: string }[]) =>
		list.filter((e) => areaEquipmentOf(e.name, [name]) !== null).length;
	const choices = new Map(
		options
			// De un equipo del área se puede agregar más de uno; de los demás, los que haya en la lista. El
			// SN lo escribe la persona, así que se cuentan por nombre.
			.filter(
				(e) =>
					area.includes(e.name) ||
					(!added.has(idOf(e)) && units(e.name, present) < units(e.name, options)),
			)
			.map((e) => [idOf(e), e]),
	);
	const pick = choices.get(chosen);
	if (day.isError && choices.size === 0)
		return (
			<p role="status" className="text-sm font-semibold text-caution">
				No se pudo cargar la lista de equipos realizados. Vuelve a abrir la ronda con señal.
			</p>
		);
	if (day.isSuccess && choices.size === 0)
		return (
			<p role="status" className="text-sm text-graphite">
				No hay más equipos realizados el {formatIsoDay(date)}. Márcalos como realizados en
				Seguimiento Biomédica y aparecerán aquí.
			</p>
		);
	return (
		<div className="controls flex flex-wrap items-end gap-3">
			<Select
				label="Equipo por agregar"
				size="field"
				className="wide min-w-0 lg:flex-1"
				placeholder={day.isLoading ? "Cargando…" : "Elige el equipo"}
				options={[...choices].map(([value, { label }]) => ({ value, label }))}
				value={pick ? chosen : ""}
				onChange={(e) => setChosen(e.target.value)}
			/>
			<Button
				variant="secondary"
				size="field"
				icon={<PlusIcon size={20} />}
				disabled={!pick}
				onClick={() => {
					if (!pick) return;
					onAdd(pick.name, chosen);
					setChosen("");
				}}
			>
				Agregar equipo
			</Button>
		</div>
	);
}

/** Otra medición de una superficie que no cumplió, después de limpiarla de nuevo. */
function Remeasure({
	title,
	hint,
	label,
	legend,
	field,
	errors,
	rlu,
	meets,
	suggested,
	onChange,
}: {
	title: string;
	hint: string;
	label: string;
	legend: string;
	/** Prefijo de los dos campos en los errores: `readings.<key>.retest`. */
	field: string;
	errors: DraftErrors;
	rlu: string;
	meets: boolean | null;
	suggested: (text: string) => boolean | null;
	onChange: (rlu: string, meets: boolean | null) => void;
}) {
	return (
		<div className="rise grid gap-4 rounded-lg bg-paper-sunk p-4 max-md:col-span-2 md:col-span-3 md:grid-cols-[1.4fr_0.8fr_1.2fr]">
			<p className="self-center text-sm">
				<span className="block font-semibold">{title}</span>
				{hint}
			</p>
			<Field
				label={label}
				size="field"
				inputMode="numeric"
				suffix="RLU"
				value={rlu}
				onChange={(x) => {
					const text = x.target.value.replace(/\D/g, "");
					onChange(text, text === "" ? null : (suggested(text) ?? meets));
				}}
				data-field={`${field}Rlu`}
				error={errors[`${field}Rlu`]}
			/>
			<Segmented
				legend={legend}
				size="field"
				options={MEETS_OPTIONS}
				value={asChoice(meets)}
				onChange={(v) => onChange(rlu, v === "yes")}
				data-field={`${field}Meets`}
				error={errors[`${field}Meets`]}
			/>
		</div>
	);
}

/** El formato en pantalla, en el mismo orden del papel. Objetivos de 56 px (§5.7). */
export function RoundForm({
	draft,
	errors,
	rluLimit,
	unitName,
	orderId,
	ownEquipment,
	areaEquipment,
	compact = false,
	onChange,
}: {
	orderId: string;
	/** Equipos que el catálogo ubica en el área, o el propio equipo visitado. */
	ownEquipment: RoundDetail["suggestions"]["equipment"];
	/** Equipos asociados al área (ADR 0048); vacío si no tiene grupo. */
	areaEquipment: readonly string[];
	draft: RoundDraft;
	errors: DraftErrors;
	rluLimit: number | null;
	unitName: string;
	/** En la lista no van la fecha, las horas ni las observaciones (ADR 0045). */
	compact?: boolean;
	onChange: (patch: Partial<RoundDraft>) => void;
}) {
	const setEquipment = (key: string, patch: Partial<EquipmentDraft>) =>
		onChange({ equipment: draft.equipment.map((e) => (e.key === key ? { ...e, ...patch } : e)) });
	const isAdmin = rolesOf(useSession()).includes("admin");
	const add = (name: string, source?: string) =>
		onChange(addEquipment(draft, name, areaEquipment, source));
	/** Un equipo del área que no está en el catálogo se puede repetir. */
	const ofArea = (e: EquipmentDraft) =>
		ownEquipment.some((o) => o.serial && o.name === e.name)
			? null
			: areaEquipmentOf(e.name, areaEquipment);
	const setReading = (key: string, patch: Partial<ReadingDraft>) =>
		onChange({ readings: draft.readings.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
	/** Con límite configurado, el resultado se propone al escribir el valor; se puede cambiar. */
	const suggested = (text: string) =>
		text.trim() === "" || Number.isNaN(Number(text)) ? null : suggestMeets(Number(text), rluLimit);

	const addAnother = (e: EquipmentDraft, label: string) => {
		const base = ofArea(e);
		return (
			base && (
				<Button
					variant="quiet"
					size="field"
					className="px-3! text-base!"
					icon={<PlusIcon size={20} />}
					aria-label={`Agregar otro: ${base}`}
					onClick={() => add(base)}
				>
					{label}
				</Button>
			)
		);
	};
	const removeRow = (e: EquipmentDraft, i: number) => (
		<Button
			variant="quiet"
			size="field"
			className="px-3!"
			aria-label={`Quitar ${e.name || `equipo ${i + 1}`}`}
			onClick={() => onChange(removeEquipment(draft, e.key))}
		>
			<TrashIcon aria-hidden="true" size={22} />
		</Button>
	);

	const location = (
		<Field
			label="Ubicación específica"
			size="field"
			value={draft.specificLocation}
			onChange={(e) => onChange({ specificLocation: e.target.value })}
			data-field="specificLocation"
			error={errors.specificLocation}
		/>
	);
	const serialField = (e: EquipmentDraft) => (
		<Field
			label="SN / Activo"
			size="field"
			value={e.serial}
			autoComplete="off"
			onChange={(x) => setEquipment(e.key, { serial: x.target.value })}
			data-field={`equipment.${e.key}.serial`}
			error={errors[`equipment.${e.key}.serial`]}
		/>
	);

	const outside =
		draft.roundDate !== "" && outsideWorkHours(draft.roundDate, [draft.startTime, draft.endTime]);

	return (
		<>
			{!compact && (
				<Section
					title="Visita"
					hint="La hora se llena automáticamente, según cuándo se marcó la visita. Cámbiala si fue distinta."
					index={0}
				>
					<div className="grid gap-4 md:grid-cols-2">
						<Field
							label="Fecha"
							type="date"
							size="field"
							value={draft.roundDate}
							onChange={(e) => onChange({ roundDate: e.target.value })}
							data-field="roundDate"
							error={errors.roundDate}
						/>
						<TimeField
							label="Hora de inicio"
							value={draft.startTime}
							onChange={(startTime) => onChange({ startTime })}
							data-field="startTime"
							error={errors.startTime}
						/>
						<Field label="Servicio" size="field" value={unitName} readOnly />
						{location}
					</div>
					{outside && (
						<p role="status" className="text-sm font-semibold text-caution">
							Queda por fuera de la jornada ({WORK_HOURS_TEXT}). Revisa la fecha y las horas.
						</p>
					)}
				</Section>
			)}
			{compact && location}

			<Section
				title="Equipos revisados"
				compact={compact}
				hint={
					compact
						? undefined
						: areaEquipment.length > 0
							? "Son los equipos asociados a esta área. Si hay más de uno del mismo, agrégalo y quedará también en la luminometría."
							: "Solo se agregan equipos que se marcaron como realizados el mismo día."
				}
				index={1}
			>
				{draft.equipment.map((e, i) => (
					<fieldset
						key={e.key}
						className="rise grid grid-cols-2 gap-x-3 gap-y-4 border-t border-rule pt-4 md:gap-x-4"
					>
						<legend className="sr-only">Equipo {i + 1}</legend>
						{compact ? (
							<>
								<div className="col-span-2 flex items-center gap-1">
									<p className="min-w-0 flex-1 font-semibold">{e.name}</p>
									{addAnother(e, "Otro")}
									{removeRow(e, i)}
								</div>
								<div className="col-span-2">{serialField(e)}</div>
							</>
						) : (
							<>
								<div className="col-span-2 flex items-end gap-2 xl:col-span-1">
									<Field
										label="Nombre del equipo"
										size="field"
										className="min-w-0 flex-1"
										value={e.name}
										readOnly
										data-field={`equipment.${e.key}.name`}
										error={errors[`equipment.${e.key}.name`]}
									/>
									{removeRow(e, i)}
								</div>
								<div className="col-span-2 grid grid-cols-2 gap-3 md:gap-4 xl:col-span-1">
									{serialField(e)}
									<Field
										label="# Reporta"
										size="field"
										value={e.reportNumber}
										onChange={(x) => setEquipment(e.key, { reportNumber: x.target.value })}
										data-field={`equipment.${e.key}.reportNumber`}
										error={errors[`equipment.${e.key}.reportNumber`]}
									/>
								</div>
							</>
						)}
						<div className="col-span-2 md:col-span-1">
							<Segmented
								legend="Estado físico"
								size="field"
								options={STATE_OPTIONS}
								value={e.physicalState}
								onChange={(physicalState) => setEquipment(e.key, { physicalState })}
								data-field={`equipment.${e.key}.physicalState`}
								error={errors[`equipment.${e.key}.physicalState`]}
							/>
						</div>
						<div className="col-span-2 md:col-span-1">
							<Segmented
								legend="Estado funcional"
								size="field"
								options={STATE_OPTIONS}
								value={e.functionalState}
								onChange={(functionalState) => setEquipment(e.key, { functionalState })}
								data-field={`equipment.${e.key}.functionalState`}
								error={errors[`equipment.${e.key}.functionalState`]}
							/>
						</div>
						{!compact && (
							<Field
								label="Observaciones"
								size="field"
								className="col-span-2"
								value={e.notes}
								onChange={(x) => setEquipment(e.key, { notes: x.target.value })}
								data-field={`equipment.${e.key}.notes`}
								error={errors[`equipment.${e.key}.notes`]}
							/>
						)}
						{!compact && (
							<div className="col-span-2 -mt-2 -ml-3 empty:hidden">
								{addAnother(e, "Agregar otro")}
							</div>
						)}
					</fieldset>
				))}
				{compact && draft.equipment.length === 0 && (
					<p className="text-sm">Esta área no tiene equipos asociados. Agrega los que revisaste.</p>
				)}
				<AddEquipment
					orderId={orderId}
					date={draft.roundDate}
					own={ownEquipment}
					area={areaEquipment}
					present={draft.equipment}
					onAdd={add}
				/>
				{!compact && (
					<TextArea
						label="Otras observaciones"
						size="field"
						value={draft.otherNotes}
						onChange={(e) => onChange({ otherNotes: e.target.value })}
						data-field="otherNotes"
						error={errors.otherNotes}
					/>
				)}
			</Section>

			<Section
				id={compact ? undefined : READINGS_ID}
				title="Medición luminometría"
				compact={compact}
				hint={
					rluLimit === null
						? "Marca si cada superficie cumple. Las que dejes sin valor no se guardan."
						: `Límite configurado: ${formatRlu(rluLimit)}. La app propone el resultado y tú lo confirmas.`
				}
				index={2}
			>
				{draft.readings.length === 0 && (
					<Message
						title={
							areaEquipment.length === 0
								? "Esta área no tiene equipos asociados"
								: "No hay superficies por medir"
						}
					>
						{areaEquipment.length > 0 ? (
							"Agrega el equipo o la superficie que vas a medir."
						) : isAdmin ? (
							<>
								Por eso no salen superficies. Asócialos en{" "}
								<Link to="/catalogo/activos" className="font-semibold text-brand underline">
									Catálogo › Áreas
								</Link>
								, en «Equipos del área», o agrega aquí la superficie que vas a medir.
							</>
						) : (
							"Por eso no salen superficies. Pide al Administrador que los asocie, o agrega la superficie que vas a medir."
						)}
					</Message>
				)}
				{draft.readings.map((r, i) => (
					<fieldset
						key={r.key}
						className="rise grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-4 border-t border-rule pt-4 md:grid-cols-[1.4fr_0.8fr_1.2fr] md:gap-x-4"
					>
						<legend className="sr-only">Superficie {i + 1}</legend>
						<div className="flex items-end gap-2 max-md:col-span-2">
							<Field
								label="Superficie"
								size="field"
								className="min-w-0 flex-1"
								value={r.surface}
								onChange={(x) => setReading(r.key, { surface: x.target.value })}
								data-field={`readings.${r.key}.surface`}
								error={errors[`readings.${r.key}.surface`]}
							/>
							<Button
								variant="quiet"
								size="field"
								className="px-3!"
								aria-label={`Quitar ${r.surface || `superficie ${i + 1}`}`}
								onClick={() =>
									onChange({ readings: draft.readings.filter((x) => x.key !== r.key) })
								}
							>
								<TrashIcon aria-hidden="true" size={22} />
							</Button>
						</div>
						<Field
							label="Valor medido"
							size="field"
							inputMode="numeric"
							suffix="RLU"
							value={r.rlu}
							onChange={(x) => {
								const text = x.target.value.replace(/\D/g, "");
								const meets = suggested(text);
								setReading(r.key, meets === null ? { rlu: text } : { rlu: text, meets });
							}}
							data-field={`readings.${r.key}.rlu`}
							error={errors[`readings.${r.key}.rlu`]}
						/>
						<Segmented
							legend="Resultado"
							size="field"
							options={MEETS_OPTIONS}
							value={asChoice(r.meets)}
							onChange={(v) => setReading(r.key, { meets: v === "yes" })}
							data-field={`readings.${r.key}.meets`}
							error={errors[`readings.${r.key}.meets`]}
						/>
						{r.meets === false && (
							<Remeasure
								title="Segunda medición"
								hint="Si limpiaron de nuevo, mide otra vez. El informe muestra los dos valores."
								label="Nuevo valor"
								legend="Resultado de la segunda"
								field={`readings.${r.key}.retest`}
								errors={errors}
								rlu={r.retestRlu}
								meets={r.retestMeets}
								suggested={suggested}
								onChange={(retestRlu, retestMeets) => setReading(r.key, { retestRlu, retestMeets })}
							/>
						)}
						{needsThird(r) && (
							<Remeasure
								title="Tercera medición"
								hint="La segunda tampoco cumplió. Si limpiaron otra vez, mide de nuevo. El informe muestra los tres valores."
								label="Tercer valor"
								legend="Resultado de la tercera"
								field={`readings.${r.key}.third`}
								errors={errors}
								rlu={r.thirdRlu ?? ""}
								meets={r.thirdMeets ?? null}
								suggested={suggested}
								onChange={(thirdRlu, thirdMeets) => setReading(r.key, { thirdRlu, thirdMeets })}
							/>
						)}
						{(r.rlu !== "" || r.notes !== "") && (
							<Field
								label="Observaciones"
								size="field"
								className="rise max-md:col-span-2 md:col-span-3"
								value={r.notes}
								onChange={(x) => setReading(r.key, { notes: x.target.value })}
								data-field={`readings.${r.key}.notes`}
								error={errors[`readings.${r.key}.notes`]}
							/>
						)}
					</fieldset>
				))}
				<Button
					variant="secondary"
					size="field"
					icon={<PlusIcon size={20} />}
					onClick={() => onChange({ readings: [...draft.readings, newReading()] })}
				>
					Agregar superficie
				</Button>
			</Section>

			<Section title="Cierre de la visita" compact={compact} index={3}>
				<div className="grid items-start gap-4 md:grid-cols-2">
					<Segmented
						legend="¿Todos los equipos que cuentan con batería quedan conectados a la red eléctrica?"
						size="field"
						options={[
							{ value: "yes", label: "Sí" },
							{ value: "no", label: "No" },
						]}
						value={asChoice(draft.batteryConnected)}
						onChange={(v) => onChange({ batteryConnected: v === "yes" })}
						data-field="batteryConnected"
						error={errors.batteryConnected}
					/>
					{!compact && (
						<TimeField
							label="Hora final"
							value={draft.endTime}
							onChange={(endTime) => onChange({ endTime })}
							data-field="endTime"
							error={errors.endTime}
						/>
					)}
					{draft.batteryConnected === false && (
						<TextArea
							label="¿Por qué motivo?"
							size="field"
							rows={2}
							className="rise md:col-span-2"
							value={draft.batteryReason}
							onChange={(e) => onChange({ batteryReason: e.target.value })}
							data-field="batteryReason"
							error={errors.batteryReason}
						/>
					)}
				</div>
			</Section>
		</>
	);
}
