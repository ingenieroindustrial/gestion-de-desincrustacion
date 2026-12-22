import { ClockIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import {
	EQUIPMENT_STATE_LABELS,
	EQUIPMENT_STATES,
	suggestMeets,
} from "../../../shared/round/schemas.ts";
import { outsideWorkHours, WORK_HOURS_TEXT } from "../../../shared/round/hours.ts";
import { bogotaHhmm } from "../../../shared/schemas/work-orders.ts";
import { formatRlu } from "../../../shared/format.ts";
import { Button } from "../../ui/Button.tsx";
import { Field, TextArea } from "../../ui/Field.tsx";
import { step } from "../../ui/motion.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import {
	type DraftErrors,
	type EquipmentDraft,
	newEquipment,
	newReading,
	type ReadingDraft,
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
	children,
}: {
	id?: string;
	title: string;
	hint?: ReactNode;
	index: number;
	children: ReactNode;
}) {
	return (
		<section
			id={id}
			className="rise surface flex scroll-mt-20 flex-col gap-4 p-4 md:p-6"
			style={step(index * 2)}
			aria-label={title}
		>
			<div>
				<h2 className="text-lg font-semibold">{title}</h2>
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
}: {
	label: string;
	value: string;
	onChange: (v: string) => void;
	error?: string | undefined;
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

/** El formato en pantalla, en el mismo orden del papel. Objetivos de 56 px (§5.7). */
export function RoundForm({
	draft,
	errors,
	rluLimit,
	unitName,
	onChange,
}: {
	draft: RoundDraft;
	errors: DraftErrors;
	rluLimit: number | null;
	unitName: string;
	onChange: (patch: Partial<RoundDraft>) => void;
}) {
	const setEquipment = (key: string, patch: Partial<EquipmentDraft>) =>
		onChange({ equipment: draft.equipment.map((e) => (e.key === key ? { ...e, ...patch } : e)) });
	const setReading = (key: string, patch: Partial<ReadingDraft>) =>
		onChange({ readings: draft.readings.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
	/** Con límite configurado, el resultado se propone al escribir el valor; se puede cambiar. */
	const suggested = (text: string) =>
		text.trim() === "" || Number.isNaN(Number(text)) ? null : suggestMeets(Number(text), rluLimit);

	const outside =
		draft.roundDate !== "" && outsideWorkHours(draft.roundDate, [draft.startTime, draft.endTime]);

	return (
		<>
			<Section
				title="Visita"
				hint="La hora se pone sola, según cuándo se marcó la visita. Cámbiela si fue distinta."
				index={0}
			>
				<div className="grid gap-4 md:grid-cols-2">
					<Field
						label="Fecha"
						type="date"
						size="field"
						value={draft.roundDate}
						onChange={(e) => onChange({ roundDate: e.target.value })}
						error={errors.roundDate}
					/>
					<TimeField
						label="Hora de inicio"
						value={draft.startTime}
						onChange={(startTime) => onChange({ startTime })}
						error={errors.startTime}
					/>
					<Field label="Servicio" size="field" value={unitName} readOnly />
					<Field
						label="Ubicación específica"
						size="field"
						value={draft.specificLocation}
						onChange={(e) => onChange({ specificLocation: e.target.value })}
						error={errors.specificLocation}
					/>
				</div>
				{outside && (
					<p role="status" className="text-sm font-semibold text-caution">
						Queda por fuera de la jornada ({WORK_HOURS_TEXT}). Revise la fecha y las horas.
					</p>
				)}
			</Section>

			<Section
				title="Equipos revisados"
				hint="Los que escriba quedan listos para la próxima visita."
				index={1}
			>
				{draft.equipment.map((e, i) => (
					<fieldset
						key={e.key}
						className="rise grid grid-cols-2 gap-x-3 gap-y-4 border-t border-rule pt-4 md:gap-x-4"
					>
						<legend className="sr-only">Equipo {i + 1}</legend>
						<div className="col-span-2 flex items-end gap-2 xl:col-span-1">
							<Field
								label="Nombre del equipo"
								size="field"
								className="min-w-0 flex-1"
								value={e.name}
								onChange={(x) => setEquipment(e.key, { name: x.target.value })}
								error={errors[`equipment.${e.key}.name`]}
							/>
							<Button
								variant="quiet"
								size="field"
								className="px-3!"
								aria-label={`Quitar ${e.name || `equipo ${i + 1}`}`}
								onClick={() =>
									onChange({ equipment: draft.equipment.filter((x) => x.key !== e.key) })
								}
							>
								<TrashIcon aria-hidden="true" size={22} />
							</Button>
						</div>
						<div className="col-span-2 grid grid-cols-2 gap-3 md:gap-4 xl:col-span-1">
							<Field
								label="SN / Activo"
								size="field"
								value={e.serial}
								onChange={(x) => setEquipment(e.key, { serial: x.target.value })}
								error={errors[`equipment.${e.key}.serial`]}
							/>
							<Field
								label="# Reporte"
								size="field"
								value={e.reportNumber}
								onChange={(x) => setEquipment(e.key, { reportNumber: x.target.value })}
								error={errors[`equipment.${e.key}.reportNumber`]}
							/>
						</div>
						<div className="col-span-2 md:col-span-1">
							<Segmented
								legend="Estado físico"
								size="field"
								options={STATE_OPTIONS}
								value={e.physicalState}
								onChange={(physicalState) => setEquipment(e.key, { physicalState })}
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
								error={errors[`equipment.${e.key}.functionalState`]}
							/>
						</div>
						<Field
							label="Observaciones"
							size="field"
							className="col-span-2"
							value={e.notes}
							onChange={(x) => setEquipment(e.key, { notes: x.target.value })}
							error={errors[`equipment.${e.key}.notes`]}
						/>
					</fieldset>
				))}
				<Button
					variant="secondary"
					size="field"
					icon={<PlusIcon size={20} />}
					onClick={() => onChange({ equipment: [...draft.equipment, newEquipment()] })}
				>
					Agregar equipo
				</Button>
				<TextArea
					label="Otras observaciones"
					size="field"
					value={draft.otherNotes}
					onChange={(e) => onChange({ otherNotes: e.target.value })}
					error={errors.otherNotes}
				/>
			</Section>

			<Section
				id={READINGS_ID}
				title="Medición luminometría"
				hint={
					rluLimit === null
						? "Marque si cada superficie cumple. Las que deje sin valor no se guardan."
						: `Límite configurado: ${formatRlu(rluLimit)}. La app propone el resultado y usted lo confirma.`
				}
				index={2}
			>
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
							error={errors[`readings.${r.key}.rlu`]}
						/>
						<Segmented
							legend="Resultado"
							size="field"
							options={MEETS_OPTIONS}
							value={asChoice(r.meets)}
							onChange={(v) => setReading(r.key, { meets: v === "yes" })}
							error={errors[`readings.${r.key}.meets`]}
						/>
						{r.meets === false && (
							<div className="rise grid gap-4 rounded-lg bg-paper-sunk p-4 max-md:col-span-2 md:col-span-3 md:grid-cols-[1.4fr_0.8fr_1.2fr]">
								<p className="self-center text-sm">
									<span className="block font-semibold">Segunda medición</span>
									Si limpiaron de nuevo, mida otra vez. El informe muestra los dos valores.
								</p>
								<Field
									label="Nuevo valor"
									size="field"
									inputMode="numeric"
									suffix="RLU"
									value={r.retestRlu}
									onChange={(x) => {
										const text = x.target.value.replace(/\D/g, "");
										setReading(r.key, {
											retestRlu: text,
											retestMeets: text === "" ? null : (suggested(text) ?? r.retestMeets),
										});
									}}
									error={errors[`readings.${r.key}.retestRlu`]}
								/>
								<Segmented
									legend="Resultado de la segunda"
									size="field"
									options={MEETS_OPTIONS}
									value={asChoice(r.retestMeets)}
									onChange={(v) => setReading(r.key, { retestMeets: v === "yes" })}
									error={errors[`readings.${r.key}.retestMeets`]}
								/>
							</div>
						)}
						{(r.rlu !== "" || r.notes !== "") && (
							<Field
								label="Observaciones"
								size="field"
								className="rise max-md:col-span-2 md:col-span-3"
								value={r.notes}
								onChange={(x) => setReading(r.key, { notes: x.target.value })}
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

			<Section title="Cierre de la visita" index={3}>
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
						error={errors.batteryConnected}
					/>
					<TimeField
						label="Hora final"
						value={draft.endTime}
						onChange={(endTime) => onChange({ endTime })}
						error={errors.endTime}
					/>
					{draft.batteryConnected === false && (
						<TextArea
							label="¿Por qué motivo?"
							size="field"
							rows={2}
							className="rise md:col-span-2"
							value={draft.batteryReason}
							onChange={(e) => onChange({ batteryReason: e.target.value })}
							error={errors.batteryReason}
						/>
					)}
				</div>
			</Section>
		</>
	);
}
