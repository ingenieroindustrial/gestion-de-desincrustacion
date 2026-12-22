import {
	ArrowLeftIcon,
	CheckCircleIcon,
	HandIcon,
	LinkIcon,
	PencilSimpleIcon,
	PlusIcon,
	SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useMemo, useState } from "react";
import { formatInteger } from "../../../shared/format.ts";
import { ASSET_STATUS_LABELS } from "../../../shared/schemas/catalog-input.ts";
import { WEEKDAY_LABELS } from "../../../shared/scheduling/days.ts";
import { defaultMonth } from "../../../shared/scheduling/monthly.ts";
import {
	EVERY_MONTHS,
	everyLabel,
	groupKey,
	type ScheduleRule,
	type ScheduleRulePatch,
	WEEK_LABELS,
} from "../../../shared/scheduling/rules.ts";
import { todayInBogota } from "../../../shared/work-order/overdue.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { SkeletonList } from "../../ui/motion.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Select } from "../../ui/Select.tsx";
import { type Asset, type Site, useCatalogList } from "../catalog/api.ts";
import { useAssetFields } from "../catalog/asset-fields.ts";
import { ResourceForm } from "../catalog/ResourceSection.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { type MonthAsset, ORDERS_KEY, useMonth } from "./api.ts";
import { dayPreference } from "./month-model.ts";

/** Textos de cada inventario. */
const INVENTORY = {
	room: {
		title: "Inventario de habitaciones",
		tab: "Habitaciones",
		add: "Agregar habitación",
		many: "habitaciones",
		empty: "Aún no hay habitaciones en esta sede",
	},
	equipment: {
		title: "Inventario de equipos",
		tab: "Equipos",
		add: "Agregar equipo",
		many: "equipos",
		empty: "Aún no hay equipos en esta sede",
	},
} as const;
type View = "all" | "custom" | "manual";

const isCustom = (a: ScheduleRule) =>
	a.everyMonths !== 1 ||
	a.preferredWeek !== null ||
	a.preferredWeekday !== null ||
	a.ownMinutes !== null ||
	a.groupName !== null;

/**
 * Inventario de habitaciones e inventario de equipos (ADR 0036): qué existe en la sede y cómo entra
 * cada uno a la programación automática (ADR 0033).
 */
export function InventoryPage({
	initialSearch,
	assetClass,
	onClass,
}: {
	initialSearch: string;
	assetClass: MonthAsset["class"];
	onClass: (assetClass: MonthAsset["class"]) => void;
}) {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const [chosenSite, setChosenSite] = useState("");
	const siteId = chosenSite || (sites.data?.[0]?.id ?? "");
	const context = useMonth(siteId, defaultMonth(todayInBogota()));
	return (
		<>
			<PageHeader
				guide="inventory"
				title={INVENTORY[assetClass].title}
				eyebrow="Programación"
				actions={
					<Link to="/programacion" className={buttonClasses("quiet")}>
						<ArrowLeftIcon aria-hidden="true" size={18} />
						Volver a Programación
					</Link>
				}
			>
				La programación del mes sale de estos dos inventarios. Define qué se programa
				automáticamente, cada cuánto, en qué días y qué se programa junto.
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-6 md:px-8">
				{siteId && (
					<Select
						label="Sede"
						className="lg:self-start"
						options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
						value={siteId}
						onChange={(e) => setChosenSite(e.target.value)}
					/>
				)}
				{context.isError ? (
					<Message tone="fail" title="No se pudo cargar el inventario">
						{context.error instanceof ApiProblem
							? context.error.problem.detail
							: "Intenta de nuevo."}
					</Message>
				) : context.data ? (
					<InventoryBoard
						key={`${siteId}:${assetClass}`}
						assetClass={assetClass}
						onClass={onClass}
						siteId={siteId}
						all={context.data.assets}
						initialSearch={initialSearch}
					/>
				) : sites.isSuccess && !siteId ? (
					<EmptyState title="Aún no hay sedes">
						Crea la sede, sus pisos y sus servicios en el catálogo para poder programar.
					</EmptyState>
				) : (
					<SkeletonList label="Cargando habitaciones y equipos…" rows={8} />
				)}
			</div>
		</>
	);
}

function InventoryBoard({
	siteId,
	all,
	assetClass,
	onClass,
	initialSearch,
}: {
	siteId: string;
	/** Habitaciones y equipos: los grupos juntan los dos inventarios. */
	all: MonthAsset[];
	assetClass: MonthAsset["class"];
	onClass: (assetClass: MonthAsset["class"]) => void;
	initialSearch: string;
}) {
	const names = INVENTORY[assetClass];
	const assets = useMemo(() => all.filter((a) => a.class === assetClass), [all, assetClass]);
	const catalogSearch = `class=${assetClass}&siteId=${siteId}`;
	const catalog = useQuery({
		queryKey: ["catalog", "assets", catalogSearch],
		queryFn: () => api<Asset[]>(`/catalog/assets?${catalogSearch}`),
	});
	const [form, setForm] = useState<Asset | "new" | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [view, setView] = useState<View>("all");
	const [unitId, setUnitId] = useState("");
	const [search, setSearch] = useState(initialSearch);
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	const [editing, setEditing] = useState<string[]>([]);
	const [saved, setSaved] = useState(0);

	const units = useMemo(
		() =>
			[...new Map(assets.map((a) => [a.unitId, a.unitName]))].sort((a, b) =>
				a[1].localeCompare(b[1], "es"),
			),
		[assets],
	);
	const groups = useMemo(() => {
		const map = new Map<string, { name: string; count: number }>();
		for (const a of all) {
			const key = groupKey(a.groupName);
			if (key === null || a.groupName === null) continue;
			const group = map.get(key) ?? { name: a.groupName, count: 0 };
			map.set(key, { ...group, count: group.count + 1 });
		}
		return map;
	}, [all]);
	const needle = search.trim().toLowerCase();
	const shown = assets.filter(
		(a) =>
			(!unitId || a.unitId === unitId) &&
			(view === "all" || (view === "manual" ? !a.included : a.included && isCustom(a))) &&
			(!needle || `${a.code} ${a.name} ${a.groupName ?? ""}`.toLowerCase().includes(needle)),
	);
	const programmed = new Set(assets.map((a) => a.id));
	const apart = (catalog.data ?? []).filter(
		(a) =>
			!programmed.has(a.id) &&
			view === "all" &&
			(!unitId || a.unitId === unitId) &&
			(!needle || `${a.code} ${a.name}`.toLowerCase().includes(needle)),
	);
	const openForm = (id: string) => {
		setNotice(null);
		setForm(catalog.data?.find((a) => a.id === id) ?? null);
	};
	const allSelected = shown.length > 0 && shown.every((a) => selected.has(a.id));
	const toggle = (id: string) =>
		setSelected((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	const manual = assets.filter((a) => !a.included).length;

	return (
		<>
			<div className="controls flex flex-wrap items-end justify-between gap-3">
				<div className="wide min-w-0 lg:flex-1">
					<Segmented
						legend="Inventario"
						hideLegend
						size="field"
						value={assetClass}
						onChange={onClass}
						options={(["room", "equipment"] as const).map((c) => ({
							value: c,
							label: INVENTORY[c].tab,
							count: formatInteger(all.filter((a) => a.class === c).length),
						}))}
					/>
				</div>
				<Button
					size="field"
					icon={<PlusIcon size={20} />}
					onClick={() => {
						setNotice(null);
						setForm("new");
					}}
				>
					{names.add}
				</Button>
			</div>
			<div className="controls flex flex-wrap items-end gap-3">
				<Segmented<View>
					legend="Parámetros"
					value={view}
					onChange={setView}
					options={[
						{ value: "all", label: "Todos" },
						{ value: "custom", label: "Con ajustes" },
						{ value: "manual", label: `Solo a mano (${formatInteger(manual)})` },
					]}
				/>
				<Select
					label="Servicio"
					placeholder="Todos"
					className="lg:min-w-52"
					options={units.map(([value, label]) => ({ value, label }))}
					value={unitId}
					onChange={(e) => setUnitId(e.target.value)}
				/>
				<Field
					label="Buscar"
					type="search"
					placeholder="Código o nombre"
					className="lg:min-w-52"
					value={search}
					onChange={(e) => setSearch(e.target.value)}
				/>
			</div>

			{saved > 0 && (
				<Message
					tone="ok"
					title={`Parámetros guardados en ${formatInteger(saved)} ${saved === 1 ? "activo" : "activos"}`}
				>
					Rigen desde la próxima vez que generes la programación. Las órdenes ya programadas no
					cambian.
				</Message>
			)}

			{notice && <Message tone="ok" title={notice} />}

			{shown.length === 0 ? (
				<EmptyState title={assets.length === 0 ? names.empty : "Nada coincide con esos filtros"}>
					{assets.length === 0
						? `Usa «${names.add}» para empezar.`
						: "Cambia el servicio, los parámetros o la búsqueda."}
				</EmptyState>
			) : (
				<section aria-label={names.title} className="surface overflow-hidden">
					<label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-rule bg-paper-sunk/70 px-4 text-sm font-semibold">
						<input
							type="checkbox"
							className="size-5 accent-brand"
							checked={allSelected}
							onChange={() =>
								setSelected(allSelected ? new Set() : new Set(shown.map((a) => a.id)))
							}
						/>
						Seleccionar {shown.length === 1 ? "el resultado" : `los ${formatInteger(shown.length)}`}
					</label>
					<ul className="divide-y divide-rule">
						{shown.map((a) => (
							<RuleRow
								key={a.id}
								asset={a}
								groupSize={groups.get(groupKey(a.groupName) ?? "")?.count ?? 0}
								selected={selected.has(a.id)}
								onToggle={() => toggle(a.id)}
								onEdit={() => {
									setSaved(0);
									setEditing([a.id]);
								}}
								onData={() => openForm(a.id)}
							/>
						))}
					</ul>
				</section>
			)}

			{apart.length > 0 && (
				<section aria-labelledby="aparte" className="surface overflow-hidden">
					<header className="border-b border-rule bg-paper-sunk/70 px-4 py-3">
						<h2 id="aparte" className="font-semibold">
							No se programan por separado
						</h2>
						<p className="text-sm text-graphite">
							Van con su habitación o están fuera de servicio.
						</p>
					</header>
					<ul className="divide-y divide-rule">
						{apart.map((a) => (
							<li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
								<span className="flex min-w-0 flex-col">
									<span className="font-mono text-sm font-semibold">{a.code}</span>
									<span className="text-sm lg:truncate">{a.name}</span>
									<span className="text-xs text-graphite">
										{a.status === "active"
											? `Se revisa con ${a.roomCode ?? "su habitación"}`
											: ASSET_STATUS_LABELS[a.status]}
									</span>
								</span>
								<EditButton code={a.code} onClick={() => openForm(a.id)} />
							</li>
						))}
					</ul>
				</section>
			)}

			{selected.size > 0 && (
				<div className="rise glass sticky bottom-24 z-10 flex flex-wrap items-center justify-between gap-3 p-4 lg:bottom-4">
					<p role="status" className="font-semibold">
						{selected.size === 1
							? "1 seleccionado"
							: `${formatInteger(selected.size)} seleccionados`}
					</p>
					<div className="controls flex flex-wrap gap-2">
						<Button variant="quiet" onClick={() => setSelected(new Set())}>
							Quitar selección
						</Button>
						<Button
							icon={<SlidersHorizontalIcon size={18} />}
							onClick={() => {
								setSaved(0);
								setEditing([...selected]);
							}}
						>
							Cambiar parámetros
						</Button>
					</div>
				</div>
			)}

			<Dialog
				open={editing.length > 0}
				onClose={() => setEditing([])}
				title={
					editing.length === 1
						? (assets.find((a) => a.id === editing[0])?.code ?? "")
						: `${formatInteger(editing.length)} ${names.many}`
				}
				description={
					editing.length === 1
						? describe(assets.find((a) => a.id === editing[0]))
						: "Solo se cambia lo que modifiques aquí."
				}
			>
				<RuleForm
					key={editing.join()}
					siteId={siteId}
					assets={assets.filter((a) => editing.includes(a.id))}
					groups={[...groups.values()].map((g) => g.name)}
					onClose={() => setEditing([])}
					onSaved={(n) => {
						setSaved(n);
						setEditing([]);
						setSelected(new Set());
					}}
				/>
			</Dialog>

			<Dialog
				open={form !== null}
				onClose={() => setForm(null)}
				title={form === null ? "" : form === "new" ? names.add : `Editar ${form.code}`}
			>
				{form !== null && (
					<AssetForm
						key={form === "new" ? "new" : form.id}
						assetClass={assetClass}
						siteId={siteId}
						asset={form === "new" ? null : form}
						onClose={() => setForm(null)}
						onDone={(text) => {
							setForm(null);
							setSelected(new Set());
							setNotice(text);
						}}
					/>
				)}
			</Dialog>
		</>
	);
}

function EditButton({ code, onClick }: { code: string; onClick: () => void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cx(buttonClasses("quiet"), "min-h-11 cursor-pointer")}
		>
			<PencilSimpleIcon aria-hidden="true" size={18} />
			<span className="max-lg:sr-only">Editar</span>
			<span className="sr-only"> {code}</span>
		</button>
	);
}

/** Datos de una habitación o un equipo, y su salida del inventario. */
function AssetForm({
	assetClass,
	siteId,
	asset,
	onClose,
	onDone,
}: {
	assetClass: MonthAsset["class"];
	siteId: string;
	asset: Asset | null;
	onClose: () => void;
	onDone: (notice: string) => void;
}) {
	const fields = useAssetFields(assetClass, siteId);
	const refresh = () => queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
	const archive = useMutation({
		mutationFn: (id: string) => api<Asset>(`/catalog/assets/${id}/archive`, { method: "POST" }),
		onSuccess: async (row) => {
			await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ["catalog"] })]);
			onDone(`${row.code} salió del inventario.`);
		},
	});
	return (
		<div className="flex flex-col gap-6">
			<ResourceForm<Asset>
				bare
				title={asset ? `Editar ${asset.code}` : INVENTORY[assetClass].add}
				path="/catalog/assets"
				fields={fields}
				initialRow={asset ? { ...asset } : { status: "active" }}
				fixed={{ class: assetClass }}
				editing={asset}
				onClose={onClose}
				onSaved={(row) => {
					void refresh();
					onDone(`Se guardó ${row.code}.`);
				}}
			/>
			{asset && (
				<div className="flex flex-col items-start gap-3 border-t border-rule pt-5">
					<h3 className="font-semibold">Quitar del inventario</h3>
					<p className="text-sm text-graphite">
						No se borra: conserva su historia y se puede restaurar en Catálogo. Sus órdenes
						pendientes siguen vigentes; si no se van a hacer, quítalas primero en Programación.
					</p>
					{archive.error && (
						<Message tone="fail" title="No se pudo quitar">
							{archive.error instanceof ApiProblem
								? archive.error.problem.detail
								: "Intenta de nuevo."}
						</Message>
					)}
					<Button
						variant="danger"
						disabled={archive.isPending}
						onClick={() => archive.mutate(asset.id)}
					>
						{archive.isPending ? "Quitando…" : `Quitar ${asset.code}`}
					</Button>
				</div>
			)}
		</div>
	);
}

const describe = (a: MonthAsset | undefined) => a && `${a.name} · ${a.unitName} · ${a.floorName}`;

function RuleRow({
	asset,
	groupSize,
	selected,
	onToggle,
	onEdit,
	onData,
}: {
	asset: MonthAsset;
	groupSize: number;
	selected: boolean;
	onToggle: () => void;
	onEdit: () => void;
	onData: () => void;
}) {
	const Icon = asset.included ? CheckCircleIcon : HandIcon;
	return (
		<li
			className={cx(
				"grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 transition-colors lg:grid-cols-[auto_minmax(0,1.3fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_auto]",
				selected ? "bg-highlight" : "hover:bg-highlight/35",
			)}
		>
			<label className="-my-2 flex size-11 cursor-pointer items-center justify-center max-lg:-ml-2">
				<input
					type="checkbox"
					className="size-5 accent-brand"
					checked={selected}
					onChange={onToggle}
				/>
				<span className="sr-only">Seleccionar {asset.code}</span>
			</label>
			<span className="flex min-w-0 flex-col">
				<span className="font-mono text-sm font-semibold">{asset.code}</span>
				<span className="text-sm lg:truncate">{asset.name}</span>
			</span>
			<Cell>
				<span className="truncate font-semibold max-lg:font-normal max-lg:text-graphite">
					{asset.unitName}
				</span>
				<span className="text-xs text-graphite max-lg:hidden">{asset.floorName}</span>
			</Cell>
			<Cell>
				<span
					className={cx(
						"inline-flex items-center gap-1.5 font-semibold",
						asset.included ? "text-ok" : "text-graphite",
					)}
				>
					<Icon aria-hidden="true" size={16} className="shrink-0" />
					{asset.included ? everyLabel(asset.everyMonths) : "Solo a mano"}
				</span>
				<span className="text-xs text-graphite">
					{asset.included && `${dayPreference(asset) || "cualquier día hábil"} · `}
					{asset.minutes} min
				</span>
			</Cell>
			<Cell>
				{asset.groupName && (
					<span className="inline-flex min-w-0 items-center gap-1.5">
						<LinkIcon aria-hidden="true" size={16} className="shrink-0 text-brand" />
						<span className="truncate">
							{asset.groupName} <span className="text-xs text-graphite">({groupSize})</span>
						</span>
					</span>
				)}
			</Cell>
			<span className="flex max-lg:col-start-3 max-lg:row-start-1">
				<button
					type="button"
					onClick={onEdit}
					className={cx(buttonClasses("quiet"), "min-h-11 cursor-pointer")}
				>
					<SlidersHorizontalIcon aria-hidden="true" size={18} />
					<span className="max-lg:sr-only">Parámetros</span>
					<span className="sr-only"> de {asset.code}</span>
				</button>
				<EditButton code={asset.code} onClick={onData} />
			</span>
		</li>
	);
}

function Cell({ children }: { children: ReactNode }) {
	return (
		<span className="flex min-w-0 flex-col text-sm empty:hidden max-lg:col-span-2 max-lg:col-start-2 lg:empty:flex">
			{children}
		</span>
	);
}

/** Valor que comparten todos; `undefined` si difieren. */
function common<K extends keyof ScheduleRule>(
	assets: readonly MonthAsset[],
	key: K,
): ScheduleRule[K] | undefined {
	const first = assets[0]?.[key];
	return assets.every((a) => a[key] === first) ? first : undefined;
}

const MIXED = "mixed";
const mixedOption = { value: MIXED, label: "Varios valores (sin cambiar)" };

function RuleForm({
	siteId,
	assets,
	groups,
	onClose,
	onSaved,
}: {
	siteId: string;
	assets: MonthAsset[];
	groups: string[];
	onClose: () => void;
	onSaved: (n: number) => void;
}) {
	const [patch, setPatch] = useState<ScheduleRulePatch>({});
	const [minutesText, setMinutesText] = useState<string | null>(null);
	const listId = useId();
	const set = (change: ScheduleRulePatch) => setPatch((p) => ({ ...p, ...change }));
	const value = <K extends keyof ScheduleRule>(key: K) =>
		(key in patch ? patch[key] : common(assets, key)) as ScheduleRule[K] | undefined;
	const save = useMutation({
		mutationFn: () =>
			api<{ updated: number }>("/monthly/rules", {
				method: "PUT",
				body: { siteId, assetIds: assets.map((a) => a.id), rule: patch },
			}),
		onSuccess: async (r) => {
			await queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
			onSaved(r.updated);
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	const included = value("included");
	const every = value("everyMonths");
	const week = value("preferredWeek");
	const weekday = value("preferredWeekday");
	const minutes = value("ownMinutes");
	const group = value("groupName");
	const typeMinutes = [...new Set(assets.map((a) => a.typeMinutes))];
	const pick = (v: number | null | undefined) => (v === undefined ? MIXED : String(v ?? ""));
	const mixed = (v: unknown) => (v === undefined ? [mixedOption] : []);
	const everyOptions = [...new Set([...EVERY_MONTHS, ...(every ? [every] : [])])].sort(
		(a, b) => a - b,
	);
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				if (Object.keys(patch).length === 0) onClose();
				else save.mutate();
			}}
		>
			<Segmented
				legend="Programación automática"
				size="field"
				value={included === undefined ? null : included ? "yes" : "no"}
				onChange={(v) => set({ included: v === "yes" })}
				options={[
					{ value: "yes", label: "Incluir" },
					{ value: "no", label: "Solo a mano" },
				]}
			/>
			{included === false ? (
				<p className="text-sm text-graphite">
					No entra al generar el mes. Se puede programar a mano cuando se necesite.
				</p>
			) : (
				<>
					<Select
						label="Frecuencia"
						hint="Se cuenta desde la última visita."
						options={[
							...mixed(every),
							...everyOptions.map((n) => ({ value: String(n), label: everyLabel(n) })),
						]}
						value={pick(every)}
						onChange={(e) =>
							e.target.value !== MIXED && set({ everyMonths: Number(e.target.value) })
						}
					/>
					<div className="grid grid-cols-2 gap-3">
						<Select
							label="Semana preferida"
							options={[
								...mixed(week),
								{ value: "", label: "Cualquiera" },
								...Object.entries(WEEK_LABELS).map(([v, label]) => ({ value: v, label })),
							]}
							value={pick(week)}
							onChange={(e) =>
								e.target.value !== MIXED && set({ preferredWeek: Number(e.target.value) || null })
							}
						/>
						<Select
							label="Día preferido"
							options={[
								...mixed(weekday),
								{ value: "", label: "Cualquiera" },
								...Object.entries(WEEKDAY_LABELS)
									.slice(0, 5)
									.map(([v, label]) => ({ value: v, label })),
							]}
							value={pick(weekday)}
							onChange={(e) =>
								e.target.value !== MIXED &&
								set({ preferredWeekday: Number(e.target.value) || null })
							}
						/>
					</div>
				</>
			)}
			<Field
				label="Programar junto con (grupo)"
				list={listId}
				maxLength={60}
				value={group ?? ""}
				onChange={(e) => set({ groupName: e.target.value || null })}
				error={problem?.fieldError("rule.groupName")}
				hint={
					group === undefined
						? "Tienen grupos distintos. Si no escribes nada, no cambian."
						: "Las habitaciones y los equipos con el mismo nombre de grupo quedan el mismo día."
				}
			/>
			<datalist id={listId}>
				{groups.map((g) => (
					<option key={g} value={g} />
				))}
			</datalist>
			<Field
				label="Duración"
				type="number"
				inputMode="numeric"
				min={5}
				max={600}
				suffix="min"
				value={minutesText ?? (minutes === null || minutes === undefined ? "" : String(minutes))}
				onChange={(e) => {
					setMinutesText(e.target.value);
					set({ ownMinutes: e.target.value === "" ? null : Number(e.target.value) });
				}}
				error={problem?.fieldError("rule.ownMinutes")}
				hint={
					minutes === undefined
						? "Tienen duraciones distintas. Si no escribes nada, no cambian."
						: typeMinutes.length === 1
							? `Vacía usa la del tipo de activo: ${typeMinutes[0]} min.`
							: "Vacía usa la del tipo de cada activo."
				}
			/>
			{save.error && (
				<Message tone="fail" title="No se guardaron los parámetros">
					{problem
						? (problem.problem.detail ??
							Object.values(problem.problem.errors ?? {})
								.flat()
								.join(" "))
						: "Revisa la conexión e intenta de nuevo."}
				</Message>
			)}
			<div className="controls flex flex-wrap gap-2">
				<Button type="submit" size="field" disabled={save.isPending}>
					{save.isPending ? "Guardando…" : "Guardar parámetros"}
				</Button>
				<Button variant="quiet" size="field" onClick={onClose}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}
