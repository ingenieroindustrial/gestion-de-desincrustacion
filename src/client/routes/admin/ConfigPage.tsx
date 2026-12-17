import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { formatDateTime, formatPercent, formatRlu } from "../../../shared/format.ts";
import {
	SETTING_GROUPS,
	SETTINGS_BY_KEY,
	type SettingDef,
	type SettingGroup,
	type SettingValue,
	settingValueSchema,
} from "../../../shared/settings/registry.ts";
import { rolesOf, useSession } from "../../auth/session.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Field } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { Checkbox, Select } from "../../ui/Select.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { PageHeader } from "../common/PageHeader.tsx";

interface SettingRow extends SettingDef {
	value: SettingValue;
	isExample: boolean;
	source: string | null;
	version: number;
	changedAt: string | null;
	changedBy: string | null;
}

interface TargetRow {
	kpiKey: string;
	label: string;
	higherIsBetter: boolean;
	target: number | null;
	validFrom: string | null;
	isExample: boolean;
}

interface ThresholdSet {
	id: string;
	luminometerModel: string;
	surfaceCategory: "near_patient" | "high_touch" | "environmental";
	passMax: number;
	cautionMax: number | null;
	version: number;
	effectiveFrom: string;
	isExample: boolean;
}

const SURFACES: Record<ThresholdSet["surfaceCategory"], string> = {
	near_patient: "Cerca del paciente",
	high_touch: "Alto contacto",
	environmental: "Ambiental",
};

type Tab = "parametros" | "metas" | "bandas";
const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
	{ value: "parametros", label: "Parámetros" },
	{ value: "metas", label: "Metas" },
	{ value: "bandas", label: "Bandas ATP" },
];

const EXAMPLE_NOTE = "EJEMPLO — validar con el Comité de Infecciones";

function problemText(error: unknown) {
	if (error instanceof ApiProblem)
		return (
			Object.values(error.problem.errors ?? {})
				.flat()
				.join(" ") ||
			error.problem.detail ||
			error.problem.title
		);
	return "No se pudo guardar. Intente de nuevo.";
}

function display(def: SettingDef, value: SettingValue): string {
	switch (def.kind.type) {
		case "boolean":
			return value ? "Sí" : "No";
		case "integer":
			return `${value as number} ${def.kind.unit}`;
		case "percent":
			return formatPercent(value as number, 0);
		case "time":
			return value as string;
		case "list":
			return (value as string[]).join(" · ");
		case "reasons":
			return (value as { label: string }[]).map((r) => r.label).join(" · ");
	}
}

/** Texto editable de un valor: listas una opción por línea; motivos «código | etiqueta». */
function toDraft(def: SettingDef, value: SettingValue): string {
	if (def.kind.type === "list") return (value as string[]).join("\n");
	if (def.kind.type === "reasons")
		return (value as { code: string; label: string }[])
			.map((r) => `${r.code} | ${r.label}`)
			.join("\n");
	if (def.kind.type === "percent") return String(Math.round((value as number) * 100));
	return String(value as string | number | boolean);
}

function fromDraft(def: SettingDef, draft: string | boolean): unknown {
	if (typeof draft === "boolean") return draft;
	const lines = draft
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	switch (def.kind.type) {
		case "list":
			return lines;
		case "reasons":
			return lines.map((l) => {
				const [code, ...label] = l.split("|");
				return { code: (code ?? "").trim(), label: label.join("|").trim() };
			});
		case "integer":
			return draft.trim() === "" ? Number.NaN : Number(draft);
		case "percent":
			return draft.trim() === "" ? Number.NaN : Number(draft) / 100;
		default:
			return draft.trim();
	}
}

function SettingEditor({ row, canWrite }: { row: SettingRow; canWrite: boolean }) {
	const client = useQueryClient();
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState<string | boolean>(
		row.kind.type === "boolean" ? (row.value as boolean) : toDraft(row, row.value),
	);
	const [localError, setLocalError] = useState<string | null>(null);
	const [showHistory, setShowHistory] = useState(false);
	const history = useQuery({
		queryKey: ["config", "history", row.key],
		queryFn: () =>
			api<
				Array<{ version: number; value: SettingValue; changedAt: string; changedBy: string | null }>
			>(`/admin/config/settings/${row.key}/history`),
		enabled: showHistory,
	});
	const save = useMutation({
		mutationFn: (value: unknown) =>
			api(`/admin/config/settings/${row.key}`, {
				method: "PUT",
				body: { value, expectedVersion: row.version },
			}),
		onSuccess: async () => {
			setEditing(false);
			await client.invalidateQueries({ queryKey: ["config"] });
		},
	});
	const submit = () => {
		const value = fromDraft(row, draft);
		const parsed = settingValueSchema(row).safeParse(value);
		if (!parsed.success) {
			setLocalError(parsed.error.issues[0]?.message ?? "Revise el valor.");
			return;
		}
		setLocalError(null);
		save.mutate(parsed.data);
	};
	const error = localError ?? (save.error ? problemText(save.error) : undefined);
	const kind = row.kind;
	return (
		<li className="grid grid-cols-1 gap-2 border-t border-rule py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
			<div className="flex flex-col gap-0.5">
				<p className="font-semibold">{row.label}</p>
				<p className="text-xs text-graphite">{row.help}</p>
				<p className="text-2xs text-graphite">
					Versión {row.version}
					{row.changedAt && row.version > 1
						? ` · ${formatDateTime(row.changedAt)}${row.changedBy ? ` por ${row.changedBy}` : ""}`
						: ""}
					{row.source ? ` · ${row.source}` : ""}
				</p>
			</div>
			<div className="flex flex-col gap-2">
				{!editing ? (
					<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
						<span className="font-mono text-sm font-semibold tabular">
							{display(row, row.value)}
						</span>
						{row.isExample && (
							<span className="rounded-xs border border-caution/40 bg-caution-wash px-1.5 text-2xs font-semibold text-caution">
								{EXAMPLE_NOTE}
							</span>
						)}
						<span className="ml-auto flex gap-1">
							<Button
								variant="quiet"
								onClick={() => setShowHistory(!showHistory)}
								aria-expanded={showHistory}
								icon={<ClockCounterClockwiseIcon size={16} />}
							>
								Historial
							</Button>
							{canWrite && (
								<Button variant="secondary" onClick={() => setEditing(true)}>
									Cambiar
								</Button>
							)}
						</span>
					</div>
				) : (
					<form
						className="flex flex-col gap-2"
						noValidate
						onSubmit={(e) => {
							e.preventDefault();
							submit();
						}}
					>
						{kind.type === "boolean" ? (
							<Checkbox label={row.label} checked={draft as boolean} onChange={setDraft} />
						) : kind.type === "list" || kind.type === "reasons" ? (
							<label className="flex flex-col gap-1.5 text-sm">
								<span className="font-semibold">
									{kind.type === "reasons"
										? "Un motivo por línea: código | texto"
										: "Una opción por línea"}
								</span>
								<textarea
									className="min-h-32 rounded-sm border border-control bg-paper-raised p-2 font-mono text-sm"
									value={draft as string}
									onChange={(e) => setDraft(e.target.value)}
									aria-invalid={Boolean(error)}
								/>
								{error && <span className="text-sm text-fail-strong">{error}</span>}
							</label>
						) : (
							<Field
								label={row.label}
								type={kind.type === "time" ? "time" : "number"}
								inputMode={kind.type === "time" ? undefined : "numeric"}
								value={draft as string}
								onChange={(e) => setDraft(e.target.value)}
								error={error}
								{...(kind.type === "integer"
									? { suffix: kind.unit, min: kind.min, max: kind.max }
									: kind.type === "percent"
										? { suffix: "%", min: kind.min, max: kind.max }
										: {})}
							/>
						)}
						{kind.type === "boolean" && error && (
							<p className="text-sm text-fail-strong">{error}</p>
						)}
						<div className="flex gap-2">
							<Button type="submit" disabled={save.isPending}>
								{save.isPending ? "Guardando…" : "Guardar versión nueva"}
							</Button>
							<Button
								variant="quiet"
								onClick={() => {
									setEditing(false);
									setLocalError(null);
									setDraft(
										kind.type === "boolean" ? (row.value as boolean) : toDraft(row, row.value),
									);
								}}
							>
								Cancelar
							</Button>
						</div>
					</form>
				)}
				{showHistory && (
					<ol className="flex flex-col gap-1 rounded-sm bg-paper-sunk p-2 text-xs">
						{history.isPending && <li>Cargando historial…</li>}
						{history.data?.map((h) => (
							<li key={h.version} className="flex flex-wrap gap-x-2">
								<span className="font-mono tabular">v{h.version}</span>
								<span className="font-semibold">{display(row, h.value)}</span>
								<span className="text-graphite">
									{formatDateTime(h.changedAt)} · {h.changedBy ?? "Datos iniciales"}
								</span>
							</li>
						))}
					</ol>
				)}
			</div>
		</li>
	);
}

function ParametersTab({ canWrite }: { canWrite: boolean }) {
	const settings = useQuery({
		queryKey: ["config", "settings"],
		queryFn: () => api<SettingRow[]>("/admin/config/settings"),
	});
	const [group, setGroup] = useState<SettingGroup>("atp");
	if (settings.isPending) return <p className="text-graphite">Cargando parámetros…</p>;
	if (settings.error)
		return (
			<Message tone="fail" title="No se pudieron cargar los parámetros">
				{problemText(settings.error)}
			</Message>
		);
	const rows = settings.data.filter((r) => r.group === group && SETTINGS_BY_KEY.has(r.key));
	return (
		<div className="grid grid-cols-1 gap-6 lg:grid-cols-[14rem_1fr]">
			<nav aria-label="Grupos de parámetros">
				<ul className="flex flex-row flex-wrap gap-1 lg:flex-col">
					{SETTING_GROUPS.map((g) => (
						<li key={g.key}>
							<button
								type="button"
								aria-current={group === g.key ? "true" : undefined}
								onClick={() => setGroup(g.key)}
								className={`min-h-10 w-full rounded-sm px-3 text-left text-sm ${group === g.key ? "bg-highlight font-semibold text-ink" : "text-graphite hover:bg-paper-sunk"}`}
							>
								{g.label}
							</button>
						</li>
					))}
				</ul>
			</nav>
			<section aria-label={SETTING_GROUPS.find((g) => g.key === group)?.label}>
				<ul className="flex flex-col">
					{rows.map((row) => (
						<SettingEditor key={`${row.key}-${row.version}`} row={row} canWrite={canWrite} />
					))}
				</ul>
				{group === "scheduling" && (
					<p className="mt-3 text-sm">
						Los festivos se ajustan en{" "}
						<Link to="/admin/configuracion/festivos">Configuración › Festivos</Link>. Sedes, pisos,
						servicios, tipos, frecuencias, protocolos y plantillas se editan en{" "}
						<Link to="/catalogo">Catálogo</Link>.
					</p>
				)}
			</section>
		</div>
	);
}

function TargetsTab({ canWrite }: { canWrite: boolean }) {
	const client = useQueryClient();
	const targets = useQuery({
		queryKey: ["config", "targets"],
		queryFn: () => api<TargetRow[]>("/admin/config/kpi-targets"),
	});
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const save = useMutation({
		mutationFn: (body: { kpiKey: string; target: number }) =>
			api("/admin/config/kpi-targets", { method: "PUT", body }),
		onSuccess: async (_d, v) => {
			setDrafts(({ [v.kpiKey]: _x, ...rest }) => rest);
			await client.invalidateQueries({ queryKey: ["config", "targets"] });
			await client.invalidateQueries({ queryKey: ["dashboard"] });
		},
	});
	if (targets.isPending) return <p className="text-graphite">Cargando metas…</p>;
	if (targets.error)
		return (
			<Message tone="fail" title="No se pudieron cargar las metas">
				{problemText(targets.error)}
			</Message>
		);
	return (
		<div className="flex flex-col gap-3">
			<p className="max-w-3xl text-sm text-graphite">
				Cada meta nueva rige desde que se guarda; las anteriores quedan en el historial. Las
				marcadas como ejemplo deben validarse con el Comité de Infecciones.
			</p>
			{save.error && (
				<Message tone="fail" title="No se guardó la meta">
					{problemText(save.error)}
				</Message>
			)}
			<table className="w-full max-w-4xl text-sm">
				<thead>
					<tr className="border-b border-rule text-left text-xs text-graphite">
						<th scope="col" className="py-2 font-semibold">
							Indicador
						</th>
						<th scope="col" className="py-2 font-semibold">
							Meta vigente
						</th>
						<th scope="col" className="py-2 font-semibold">
							Nueva meta
						</th>
					</tr>
				</thead>
				<tbody>
					{targets.data.map((t) => (
						<tr key={t.kpiKey} className="border-b border-rule align-top">
							<th scope="row" className="py-2 pr-3 text-left font-normal">
								<span className="font-semibold">{t.label}</span>
								<span className="block text-xs text-graphite">
									{t.higherIsBetter ? "Mayor es mejor" : "Menor es mejor"}
								</span>
							</th>
							<td className="py-2 pr-3">
								<span className="font-mono font-semibold tabular">
									{t.target === null ? "Sin meta" : formatPercent(t.target, 1)}
								</span>
								{t.isExample && <span className="block text-2xs text-caution">{EXAMPLE_NOTE}</span>}
								{t.validFrom && (
									<span className="block text-2xs text-graphite">
										Desde {formatDateTime(t.validFrom)}
									</span>
								)}
							</td>
							<td className="py-2">
								{canWrite && (
									<form
										className="flex items-end gap-2"
										onSubmit={(e) => {
											e.preventDefault();
											const n = Number(drafts[t.kpiKey]);
											if (Number.isFinite(n)) save.mutate({ kpiKey: t.kpiKey, target: n / 100 });
										}}
									>
										<Field
											label={`Nueva meta de ${t.label}`}
											className="w-28"
											type="number"
											min={0}
											max={100}
											step={0.1}
											suffix="%"
											value={drafts[t.kpiKey] ?? ""}
											onChange={(e) => setDrafts({ ...drafts, [t.kpiKey]: e.target.value })}
										/>
										<Button
											type="submit"
											variant="secondary"
											disabled={!drafts[t.kpiKey] || save.isPending}
										>
											Guardar
										</Button>
									</form>
								)}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function ThresholdsTab({ canWrite }: { canWrite: boolean }) {
	const client = useQueryClient();
	const data = useQuery({
		queryKey: ["config", "thresholds"],
		queryFn: () => api<{ sets: ThresholdSet[]; models: string[] }>("/admin/config/thresholds"),
	});
	const [form, setForm] = useState({
		luminometerModel: "",
		surfaceCategory: "near_patient" as ThresholdSet["surfaceCategory"],
		passMax: "",
		cautionMax: "",
	});
	const save = useMutation({
		mutationFn: () =>
			api("/admin/config/thresholds", {
				method: "POST",
				body: {
					luminometerModel: form.luminometerModel,
					surfaceCategory: form.surfaceCategory,
					passMax: Number(form.passMax),
					cautionMax: form.cautionMax === "" ? null : Number(form.cautionMax),
				},
			}),
		onSuccess: async () => {
			setForm({ ...form, passMax: "", cautionMax: "" });
			await client.invalidateQueries({ queryKey: ["config", "thresholds"] });
		},
	});
	if (data.isPending) return <p className="text-graphite">Cargando bandas…</p>;
	if (data.error)
		return (
			<Message tone="fail" title="No se pudieron cargar las bandas">
				{problemText(data.error)}
			</Message>
		);
	// Vigentes: la versión más alta por modelo y categoría.
	const current = new Map<string, ThresholdSet>();
	for (const s of data.data.sets) {
		const k = `${s.luminometerModel}|${s.surfaceCategory}`;
		if (!current.has(k)) current.set(k, s);
	}
	const models = [
		...new Set([...data.data.models, ...data.data.sets.map((s) => s.luminometerModel)]),
	];
	return (
		<div className="flex flex-col gap-6">
			<p className="max-w-3xl text-sm text-graphite">
				Las bandas son por modelo de luminómetro y categoría de superficie: las RLU de marcas
				distintas no son comparables. Cada cambio crea una versión; las lecturas guardan la versión
				con la que se evaluaron.
			</p>
			<table className="w-full max-w-4xl text-sm">
				<thead>
					<tr className="border-b border-rule text-left text-xs text-graphite">
						<th scope="col" className="py-2 font-semibold">
							Modelo
						</th>
						<th scope="col" className="py-2 font-semibold">
							Superficie
						</th>
						<th scope="col" className="py-2 text-right font-semibold">
							Conforme hasta
						</th>
						<th scope="col" className="py-2 text-right font-semibold">
							Precaución hasta
						</th>
						<th scope="col" className="py-2 pl-3 font-semibold">
							Versión
						</th>
					</tr>
				</thead>
				<tbody>
					{[...current.values()].map((s) => (
						<tr key={s.id} className="border-b border-rule">
							<th scope="row" className="py-2 text-left font-semibold">
								{s.luminometerModel}
							</th>
							<td className="py-2">{SURFACES[s.surfaceCategory]}</td>
							<td className="py-2 text-right font-mono tabular">{formatRlu(s.passMax)}</td>
							<td className="py-2 text-right font-mono tabular">
								{s.cautionMax === null ? "Sin banda" : formatRlu(s.cautionMax)}
							</td>
							<td className="py-2 pl-3 text-xs">
								v{s.version} · {formatDateTime(s.effectiveFrom)}
								{s.isExample && <span className="block text-2xs text-caution">{EXAMPLE_NOTE}</span>}
							</td>
						</tr>
					))}
				</tbody>
			</table>
			{canWrite && (
				<form
					className="surface flex max-w-4xl flex-col gap-3 p-4"
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate();
					}}
				>
					<h2 className="font-semibold">Nueva versión de bandas</h2>
					<div className="grid grid-cols-1 gap-3 md:grid-cols-4">
						<Select
							label="Modelo"
							placeholder="Elija un modelo"
							value={form.luminometerModel}
							onChange={(e) => setForm({ ...form, luminometerModel: e.target.value })}
							options={models.map((m) => ({ value: m, label: m }))}
							required
						/>
						<Select
							label="Superficie"
							value={form.surfaceCategory}
							onChange={(e) =>
								setForm({
									...form,
									surfaceCategory: e.target.value as ThresholdSet["surfaceCategory"],
								})
							}
							options={Object.entries(SURFACES).map(([value, label]) => ({ value, label }))}
						/>
						<Field
							label="Conforme hasta"
							type="number"
							min={0}
							suffix="RLU"
							required
							value={form.passMax}
							onChange={(e) => setForm({ ...form, passMax: e.target.value })}
						/>
						<Field
							label="Precaución hasta"
							hint="Vacío: sin banda de precaución"
							type="number"
							min={0}
							suffix="RLU"
							value={form.cautionMax}
							onChange={(e) => setForm({ ...form, cautionMax: e.target.value })}
						/>
					</div>
					{save.error && (
						<Message tone="fail" title="No se guardaron las bandas">
							{problemText(save.error)}
						</Message>
					)}
					<div>
						<Button type="submit" disabled={save.isPending}>
							{save.isPending ? "Guardando…" : "Guardar versión nueva"}
						</Button>
					</div>
				</form>
			)}
		</div>
	);
}

/** Configuración (§4.11): parámetros, metas y bandas versionados y auditados. */
export function ConfigPage() {
	const roles = rolesOf(useSession());
	const canWrite = roles.includes("admin");
	const [tab, setTab] = useState<Tab>("parametros");
	return (
		<div className="flex flex-col">
			<PageHeader title="Configuración" eyebrow="Administración">
				Todo cambio crea una versión nueva con fecha y autor; nada se sobrescribe.
				{!canWrite && " Su rol puede consultar, no cambiar."}
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				<div className="max-w-md">
					<Segmented legend="Sección" options={TABS} value={tab} onChange={setTab} />
				</div>
				{tab === "parametros" && <ParametersTab canWrite={canWrite} />}
				{tab === "metas" && <TargetsTab canWrite={canWrite} />}
				{tab === "bandas" && <ThresholdsTab canWrite={canWrite} />}
			</div>
		</div>
	);
}
