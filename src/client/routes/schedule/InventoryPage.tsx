import {
	ArrowLeftIcon,
	CheckCircleIcon,
	HandIcon,
	PencilSimpleIcon,
	PlusIcon,
	SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { formatInteger } from "../../../shared/format.ts";
import { ASSET_STATUS_LABELS } from "../../../shared/schemas/catalog-input.ts";
import type { AreaRule } from "../../../shared/scheduling/cycle.ts";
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
import { type Asset, byId, type Site, type Unit, useCatalogList } from "../catalog/api.ts";
import { useAssetFields } from "../catalog/asset-fields.ts";
import { ResourceForm } from "../catalog/ResourceSection.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { type Area, ORDERS_KEY, useCycleContext } from "./api.ts";
import { AreaFilters, type AreaPlace, inPlace } from "./AreaFilters.tsx";
import { areaCount } from "./cycle-text.ts";

type View = "all" | "cycle" | "manual";

/** Inventario de áreas (ADR 0046): qué existe en la sede y qué entra solo a cada ciclo. */
export function InventoryPage({ initialSearch }: { initialSearch: string }) {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const [chosenSite, setChosenSite] = useState("");
	const siteId = chosenSite || (sites.data?.[0]?.id ?? "");
	const context = useCycleContext(siteId);
	return (
		<>
			<PageHeader
				guide="inventory"
				title="Inventario de áreas"
				eyebrow="Programación"
				actions={
					<Link to="/programacion" className={buttonClasses("quiet")}>
						<ArrowLeftIcon aria-hidden="true" size={18} />
						Volver a Programación
					</Link>
				}
			>
				Todo lo que se desincrusta en la sede. Al abrir un ciclo entran todas, menos las marcadas
				«Solo a mano».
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
						key={siteId}
						siteId={siteId}
						areas={context.data.areas}
						initialSearch={initialSearch}
					/>
				) : sites.isSuccess && !siteId ? (
					<EmptyState title="Aún no hay sedes">
						Crea la sede, sus pisos y sus servicios en el catálogo para poder programar.
					</EmptyState>
				) : (
					<SkeletonList label="Cargando las áreas…" rows={8} />
				)}
			</div>
		</>
	);
}

function InventoryBoard({
	siteId,
	areas,
	initialSearch,
}: {
	siteId: string;
	areas: Area[];
	initialSearch: string;
}) {
	const catalog = useQuery({
		queryKey: ["catalog", "assets", `siteId=${siteId}`],
		queryFn: () => api<Asset[]>(`/catalog/assets?siteId=${siteId}`),
	});
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const unitById = byId(units.data);
	const [form, setForm] = useState<Asset | "new" | null>(null);
	const [notice, setNotice] = useState<{ title: string; text?: string } | null>(null);
	const [view, setView] = useState<View>("all");
	const [place, setPlace] = useState<AreaPlace>({ q: initialSearch || undefined });
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
	const [editing, setEditing] = useState<string[]>([]);

	const placed = areas.filter((a) => inPlace(a, place));
	const manual = placed.filter((a) => !a.included);
	const shown =
		view === "all" ? placed : view === "manual" ? manual : placed.filter((a) => a.included);
	const listed = new Set(areas.map((a) => a.id));
	const apart = (catalog.data ?? []).filter((a) => {
		if (listed.has(a.id) || view !== "all") return false;
		const unit = unitById.get(a.unitId);
		return inPlace(
			{ ...a, floorId: unit?.floorId ?? "", unitName: unit?.name ?? "", floorName: "" },
			place,
		);
	});
	const openForm = (id: string) => {
		setNotice(null);
		setForm(catalog.data?.find((a) => a.id === id) ?? null);
	};
	const edit = (ids: string[]) => {
		setNotice(null);
		setEditing(ids);
	};
	const allSelected = shown.length > 0 && shown.every((a) => selected.has(a.id));
	const toggle = (id: string) =>
		setSelected((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	const single = editing.length === 1 ? areas.find((a) => a.id === editing[0]) : undefined;

	return (
		<>
			<div className="controls flex flex-wrap items-end justify-between gap-3">
				<div className="wide min-w-0 lg:flex-1">
					<Segmented<View>
						legend="Programación"
						hideLegend
						size="field"
						value={view}
						onChange={setView}
						options={[
							{ value: "all", label: "Todas", count: formatInteger(placed.length) },
							{
								value: "cycle",
								label: "En cada ciclo",
								count: formatInteger(placed.length - manual.length),
							},
							{ value: "manual", label: "Solo a mano", count: formatInteger(manual.length) },
						]}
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
					Agregar área
				</Button>
			</div>
			<AreaFilters areas={areas} value={place} onChange={setPlace} />

			{notice && (
				<Message tone="ok" title={notice.title}>
					{notice.text}
				</Message>
			)}

			{shown.length === 0 ? (
				<EmptyState
					title={
						areas.length === 0 ? "Aún no hay áreas en esta sede" : "Nada coincide con esos filtros"
					}
				>
					{areas.length === 0
						? "Usa «Agregar área» para empezar."
						: "Cambia el piso, el servicio o la búsqueda."}
				</EmptyState>
			) : (
				<section aria-label="Áreas" className="surface overflow-hidden">
					<label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-rule bg-paper-sunk/70 px-4 text-sm font-semibold">
						<input
							type="checkbox"
							className="size-5 accent-brand"
							checked={allSelected}
							onChange={() =>
								setSelected(allSelected ? new Set() : new Set(shown.map((a) => a.id)))
							}
						/>
						Seleccionar {shown.length === 1 ? "el resultado" : `las ${formatInteger(shown.length)}`}
					</label>
					<ul className="divide-y divide-rule">
						{shown.map((a) => (
							<AreaRow
								key={a.id}
								area={a}
								selected={selected.has(a.id)}
								onToggle={() => toggle(a.id)}
								onEdit={() => edit([a.id])}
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
						<p className="text-sm text-graphite">Están dentro de otra área o fuera de servicio.</p>
					</header>
					<ul className="divide-y divide-rule">
						{apart.map((a) => (
							<li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
								<span className="flex min-w-0 flex-col">
									<span className="font-mono text-sm font-semibold">{a.code}</span>
									<span className="text-sm lg:truncate">{a.name}</span>
									<span className="text-xs text-graphite">
										{a.status === "active"
											? `Se revisa con ${a.roomCode ?? "el área donde está"}`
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
						{areaCount(selected.size)} {selected.size === 1 ? "seleccionada" : "seleccionadas"}
					</p>
					<div className="controls flex flex-wrap gap-2">
						<Button variant="quiet" onClick={() => setSelected(new Set())}>
							Quitar selección
						</Button>
						<Button icon={<SlidersHorizontalIcon size={18} />} onClick={() => edit([...selected])}>
							Cambiar parámetros
						</Button>
					</div>
				</div>
			)}

			<Dialog
				open={editing.length > 0}
				onClose={() => setEditing([])}
				title={single ? single.code : areaCount(editing.length)}
				description={
					single
						? `${single.name} · ${single.unitName} · ${single.floorName}`
						: "Solo se cambia lo que modifiques aquí."
				}
			>
				<RuleForm
					key={editing.join()}
					siteId={siteId}
					areas={areas.filter((a) => editing.includes(a.id))}
					onClose={() => setEditing([])}
					onSaved={(n) => {
						setNotice({
							title: `Parámetros guardados en ${areaCount(n)}`,
							text: "Rigen desde el próximo ciclo. El que está abierto no cambia.",
						});
						setEditing([]);
						setSelected(new Set());
					}}
				/>
			</Dialog>

			<Dialog
				open={form !== null}
				onClose={() => setForm(null)}
				title={form === null ? "" : form === "new" ? "Agregar área" : `Editar ${form.code}`}
			>
				{form !== null && (
					<AssetForm
						key={form === "new" ? "new" : form.id}
						siteId={siteId}
						asset={form === "new" ? null : form}
						onClose={() => setForm(null)}
						onDone={(title, text) => {
							setForm(null);
							setSelected(new Set());
							setNotice({ title, ...(text ? { text } : {}) });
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

/** Datos de un área y su salida del inventario. */
function AssetForm({
	siteId,
	asset,
	onClose,
	onDone,
}: {
	siteId: string;
	asset: Asset | null;
	onClose: () => void;
	onDone: (title: string, text?: string) => void;
}) {
	const { fields, fixed } = useAssetFields(siteId);
	const refresh = () => queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
	const archive = useMutation({
		mutationFn: (id: string) => api<Asset>(`/catalog/assets/${id}/archive`, { method: "POST" }),
		onSuccess: async (row) => {
			await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ["catalog"] })]);
			onDone(`${row.code} salió del inventario`);
		},
	});
	return (
		<div className="flex flex-col gap-6">
			<ResourceForm<Asset>
				bare
				title={asset ? `Editar ${asset.code}` : "Agregar área"}
				path="/catalog/assets"
				fields={fields(asset)}
				initialRow={asset ? { ...asset } : { status: "active" }}
				fixed={fixed}
				editing={asset}
				onClose={onClose}
				onSaved={(row) => {
					void refresh();
					onDone(
						`Se guardó ${row.code}`,
						asset
							? undefined
							: "Entra en el próximo ciclo. Para el actual, agrégala en Programación.",
					);
				}}
			/>
			{asset && (
				<div className="flex flex-col items-start gap-3 border-t border-rule pt-5">
					<h3 className="font-semibold">Quitar del inventario</h3>
					<p className="text-sm text-graphite">
						No se borra: conserva su historia y se puede restaurar en Catálogo. Si está pendiente en
						el ciclo y no se va a hacer, quítala primero en Programación.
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

function AreaRow({
	area,
	selected,
	onToggle,
	onEdit,
	onData,
}: {
	area: Area;
	selected: boolean;
	onToggle: () => void;
	onEdit: () => void;
	onData: () => void;
}) {
	const Icon = area.included ? CheckCircleIcon : HandIcon;
	return (
		<li
			className={cx(
				"grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 transition-colors lg:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_auto]",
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
				<span className="sr-only">Seleccionar {area.code}</span>
			</label>
			<span className="flex min-w-0 flex-col">
				<span className="font-mono text-sm font-semibold">{area.code}</span>
				<span className="text-sm lg:truncate">{area.name}</span>
				<span className="text-xs text-graphite">{area.typeName}</span>
			</span>
			<Cell>
				<span className="truncate font-semibold max-lg:font-normal max-lg:text-graphite">
					{area.unitName}
				</span>
				<span className="text-xs text-graphite max-lg:hidden">{area.floorName}</span>
			</Cell>
			<Cell>
				<span
					className={cx(
						"inline-flex items-center gap-1.5 font-semibold",
						area.included ? "text-ok" : "text-graphite",
					)}
				>
					<Icon aria-hidden="true" size={16} className="shrink-0" />
					{area.included ? "En cada ciclo" : "Solo a mano"}
				</span>
				<span className="text-xs text-graphite">{area.ownMinutes ?? area.typeMinutes} min</span>
			</Cell>
			<span className="flex max-lg:col-start-3 max-lg:row-start-1">
				<button
					type="button"
					onClick={onEdit}
					className={cx(buttonClasses("quiet"), "min-h-11 cursor-pointer")}
				>
					<SlidersHorizontalIcon aria-hidden="true" size={18} />
					<span className="max-lg:sr-only">Parámetros</span>
					<span className="sr-only"> de {area.code}</span>
				</button>
				<EditButton code={area.code} onClick={onData} />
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

/** Valor que comparten todas; `undefined` si difieren. */
function common<K extends keyof AreaRule>(areas: readonly Area[], key: K): AreaRule[K] | undefined {
	const first = areas[0]?.[key];
	return areas.every((a) => a[key] === first) ? first : undefined;
}

function RuleForm({
	siteId,
	areas,
	onClose,
	onSaved,
}: {
	siteId: string;
	areas: Area[];
	onClose: () => void;
	onSaved: (n: number) => void;
}) {
	const [included, setIncluded] = useState(() => common(areas, "included"));
	/** Nulo mientras no se escriba: lo que no se toca no cambia. */
	const [minutes, setMinutes] = useState<string | null>(null);
	const own = common(areas, "ownMinutes");
	const typeMinutes = [...new Set(areas.map((a) => a.typeMinutes))];
	const patch: Partial<AreaRule> = {
		...(included !== undefined && included !== common(areas, "included") ? { included } : {}),
		...(minutes === null ? {} : { ownMinutes: minutes === "" ? null : Number(minutes) }),
	};
	const save = useMutation({
		mutationFn: () =>
			api<{ updated: number }>("/cycles/rules", {
				method: "PUT",
				body: { siteId, assetIds: areas.map((a) => a.id), rule: patch },
			}),
		onSuccess: async (r) => {
			await queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
			onSaved(r.updated);
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				if (Object.keys(patch).length === 0) onClose();
				else save.mutate();
			}}
		>
			<div className="flex flex-col gap-2">
				<Segmented
					legend="Al abrir un ciclo"
					size="field"
					value={included === undefined ? null : included ? "yes" : "no"}
					onChange={(v) => setIncluded(v === "yes")}
					options={[
						{ value: "yes", label: "Incluir" },
						{ value: "no", label: "Solo a mano" },
					]}
				/>
				{included === false && (
					<p className="text-sm text-graphite">
						No entra sola. Se puede agregar al ciclo en Programación cuando se necesite.
					</p>
				)}
			</div>
			<Field
				label="Duración"
				type="number"
				inputMode="numeric"
				min={5}
				max={600}
				suffix="min"
				value={minutes ?? String(own ?? "")}
				onChange={(e) => setMinutes(e.target.value)}
				error={problem?.fieldError("rule.ownMinutes")}
				hint={
					own === undefined
						? "Tienen duraciones distintas. Si no escribes nada, no cambian."
						: `${typeMinutes.length === 1 ? `Vacía usa la de su tipo: ${typeMinutes[0]} min.` : "Vacía usa la del tipo de cada área."} Sirve para proponer las horas de la ronda.`
				}
			/>
			{save.error && !problem?.fieldError("rule.ownMinutes") && (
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
