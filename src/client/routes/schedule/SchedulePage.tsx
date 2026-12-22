import {
	CalendarPlusIcon,
	CaretDownIcon,
	CaretUpIcon,
	ExportIcon,
	FloppyDiskIcon,
	FunnelIcon,
	PlusIcon,
	TrashIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Role } from "../../../shared/auth/roles.ts";
import { formatDate, formatInteger, formatTime } from "../../../shared/format.ts";
import { WORK_ORDER_KIND_LABELS, WORK_ORDER_KINDS } from "../../../shared/schemas/scheduling.ts";
import { PRIORITY_LABELS, type WorkOrderQuery } from "../../../shared/schemas/work-orders.ts";
import { isOverdue } from "../../../shared/work-order/overdue.ts";
import {
	WORK_ORDER_STATUS_LABELS,
	WORK_ORDER_STATUSES,
	type WorkOrderStatus,
} from "../../../shared/work-order/states.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { Checkbox, Select } from "../../ui/Select.tsx";
import { type Site, type Unit, useCatalogList } from "../catalog/api.ts";
import { PageHeader } from "../common/PageHeader.tsx";
import {
	type OrderItem,
	type SavedFilter,
	useAssignees,
	useOrders,
	useSavedFilters,
} from "./api.ts";
import { BulkBar, type BulkResult, BulkResultMessage } from "./BulkBar.tsx";
import { NewOrderDialog, OrderDialog } from "./OrderDialogs.tsx";

type Filters = Partial<WorkOrderQuery>;

/** Estados que agrupa «Pendientes»: aún no empiezan. */
const PENDING: WorkOrderStatus[] = ["scheduled", "assigned"];
const DEFAULT_FILTERS: Filters = { statuses: PENDING, sort: "date", dir: "asc" };

const ROW_HEIGHT = 60;

/** Programación en tabla (§4.2): filtros guardados, orden, selección múltiple y acciones masivas. */
export function SchedulePage({
	roles,
	mode = "schedule",
}: {
	roles: Role[];
	mode?: "schedule" | "orders";
}) {
	// Órdenes y Programación comparten la tabla: quien programa también reasigna, mueve o cancela desde Órdenes.
	const canWrite = roles.some((r) => r === "coordinator" || r === "admin");
	const initial = mode === "orders" ? { ...DEFAULT_FILTERS, statuses: undefined } : DEFAULT_FILTERS;
	const [filters, setFilters] = useState<Filters>(initial);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [openId, setOpenId] = useState<string | null>(null);
	const [creating, setCreating] = useState(false);
	const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
	const orders = useOrders(filters);
	const items = useMemo(() => orders.data?.pages.flatMap((p) => p.items) ?? [], [orders.data]);
	const total = orders.data?.pages[0]?.total ?? 0;
	const open = items.find((o) => o.id === openId) ?? null;

	const update = (patch: Filters) => {
		setFilters((f) => ({ ...f, ...patch }));
		setSelected(new Set());
		setBulkResult(null);
	};
	const toggleSort = (sort: WorkOrderQuery["sort"]) =>
		update({ sort, dir: filters.sort === sort && filters.dir === "asc" ? "desc" : "asc" });

	return (
		<>
			<PageHeader
				title={mode === "orders" ? "Órdenes" : "Programación"}
				eyebrow="Órdenes de desincrustación"
				actions={
					mode === "schedule" && (
						<>
							<Link to="/programacion/calendario" className={buttonClasses("quiet")}>
								Calendario
							</Link>
							<Link
								to="/programacion/exportar"
								search={{
									siteId: filters.siteId,
									unitId: filters.unitId,
									crewId: filters.crewId,
									from: filters.from,
									to: filters.to,
								}}
								className={buttonClasses("quiet")}
							>
								<ExportIcon aria-hidden="true" size={18} />
								Exportar
							</Link>
							{canWrite && (
								<>
									<Link
										to="/programacion/lotes"
										className={cx("max-md:hidden", buttonClasses("quiet"))}
									>
										Lotes
									</Link>
									<Link
										to="/programacion/importar"
										className={cx("max-md:hidden", buttonClasses("quiet"))}
									>
										Importar
									</Link>
									<Link
										to="/programacion/planes/nuevo"
										className={cx("max-md:hidden", buttonClasses("secondary"))}
									>
										<CalendarPlusIcon aria-hidden="true" size={18} />
										Plan masivo
									</Link>
									<Button onClick={() => setCreating(true)}>
										<PlusIcon aria-hidden="true" size={18} />
										Nueva orden
									</Button>
								</>
							)}
						</>
					)
				}
			>
				Filtre, ordene y seleccione varias órdenes para reasignarlas, moverlas, cambiar su ventana o
				cancelarlas.
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-6 md:px-8">
				<FilterBar filters={filters} onChange={update} onReset={() => update(initial)} />

				<div className="flex flex-wrap items-center justify-between gap-3">
					<p className="text-sm text-graphite" aria-live="polite">
						{orders.isPending
							? "Cargando órdenes…"
							: `${formatInteger(total)} ${total === 1 ? "orden" : "órdenes"}`}
					</p>
				</div>

				{canWrite && selected.size > 0 && (
					<BulkBar
						ids={[...selected]}
						items={items}
						onDone={(r) => {
							setSelected(new Set());
							setBulkResult(r);
						}}
						onClear={() => setSelected(new Set())}
					/>
				)}

				{bulkResult && selected.size === 0 && <BulkResultMessage result={bulkResult} />}

				{orders.isError ? (
					<Message tone="fail" title="No se pudieron cargar las órdenes">
						{orders.error instanceof ApiProblem ? orders.error.problem.detail : "Intente de nuevo."}
					</Message>
				) : !orders.isPending && items.length === 0 ? (
					<EmptyState title="No hay órdenes con estos filtros">
						Cambie las fechas o el estado, o cree una orden manual.
					</EmptyState>
				) : (
					<>
						<OrderTable
							items={items}
							filters={filters}
							onSort={toggleSort}
							selectable={canWrite}
							selected={selected}
							setSelected={setSelected}
							onOpen={setOpenId}
							hasMore={Boolean(orders.hasNextPage)}
							loadMore={() => void orders.fetchNextPage()}
							loadingMore={orders.isFetchingNextPage}
						/>
						<OrderCards items={items} onOpen={setOpenId} />
						{orders.hasNextPage && (
							<div className="md:hidden">
								<Button
									variant="secondary"
									onClick={() => void orders.fetchNextPage()}
									disabled={orders.isFetchingNextPage}
								>
									Cargar más
								</Button>
							</div>
						)}
					</>
				)}
			</div>
			<OrderDialog order={open} canWrite={canWrite} onClose={() => setOpenId(null)} />
			{canWrite && <NewOrderDialog open={creating} onClose={() => setCreating(false)} />}
		</>
	);
}

// ── Filtros ─────────────────────────────────────────────────────────────

const STATUS_PRESETS: { value: string; label: string; statuses: WorkOrderStatus[] | undefined }[] =
	[
		{ value: "pending", label: "Pendientes", statuses: PENDING },
		{ value: "all", label: "Todos los estados", statuses: undefined },
		...WORK_ORDER_STATUSES.map((s) => ({
			value: s,
			label: WORK_ORDER_STATUS_LABELS[s],
			statuses: [s],
		})),
	];
const presetOf = (statuses: WorkOrderStatus[] | undefined) =>
	STATUS_PRESETS.find((p) => (p.statuses ?? []).join() === (statuses ?? []).join())?.value ?? "all";

function FilterBar({
	filters,
	onChange,
	onReset,
}: {
	filters: Filters;
	onChange: (f: Filters) => void;
	onReset: () => void;
}) {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const assignees = useAssignees();
	const saved = useSavedFilters();
	const [naming, setNaming] = useState(false);
	const [showFilters, setShowFilters] = useState(false);
	const gridId = useId();
	const active = (
		["siteId", "unitId", "crewId", "kind", "from", "to", "q", "unassigned"] as const
	).filter((k) => filters[k]).length;
	const [name, setName] = useState("");
	const [savedId, setSavedId] = useState("");
	const save = useMutation({
		mutationFn: () =>
			api<SavedFilter>("/saved-filters", {
				method: "POST",
				body: { view: "schedule", name, query: filters },
			}),
		onSuccess: async (f) => {
			setNaming(false);
			setName("");
			setSavedId(f.id);
			await queryClient.invalidateQueries({ queryKey: ["saved-filters"] });
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api(`/saved-filters/${id}`, { method: "DELETE" }),
		onSuccess: async () => {
			setSavedId("");
			await queryClient.invalidateQueries({ queryKey: ["saved-filters"] });
		},
	});

	const unitOptions = (units.data ?? [])
		.filter((u) => !filters.siteId || u.siteId === filters.siteId)
		.map((u) => ({ value: u.id, label: u.name }));
	const crewOptions = (assignees.data?.crews ?? [])
		.filter((c) => !filters.siteId || c.siteId === filters.siteId)
		.map((c) => ({ value: c.id, label: c.name }));

	return (
		<section aria-label="Filtros" className="flex flex-col gap-4">
			<div className="flex flex-wrap items-end gap-3">
				<Select
					label="Filtros guardados"
					placeholder={saved.data?.length ? "Elegir…" : "Aún no hay"}
					options={(saved.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
					value={savedId}
					onChange={(e) => {
						setSavedId(e.target.value);
						const f = saved.data?.find((x) => x.id === e.target.value);
						if (f) onChange({ ...DEFAULT_FILTERS, statuses: undefined, ...f.query });
					}}
				/>
				{savedId && (
					<Button
						variant="quiet"
						onClick={() => remove.mutate(savedId)}
						disabled={remove.isPending}
					>
						<TrashIcon aria-hidden="true" size={18} />
						Borrar filtro
					</Button>
				)}
				{naming ? (
					<form
						className="flex flex-wrap items-end gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							save.mutate();
						}}
					>
						<Field
							label="Nombre del filtro"
							value={name}
							onChange={(e) => setName(e.target.value)}
							error={save.error instanceof ApiProblem ? save.error.fieldError("name") : undefined}
							autoFocus
						/>
						<Button type="submit" variant="secondary" disabled={save.isPending}>
							Guardar
						</Button>
						<Button type="button" variant="quiet" onClick={() => setNaming(false)}>
							Cancelar
						</Button>
					</form>
				) : (
					<Button variant="quiet" onClick={() => setNaming(true)}>
						<FloppyDiskIcon aria-hidden="true" size={18} />
						Guardar estos filtros
					</Button>
				)}
			</div>
			<div className="md:hidden">
				<Button
					variant="secondary"
					aria-expanded={showFilters}
					aria-controls={gridId}
					onClick={() => setShowFilters((v) => !v)}
				>
					<FunnelIcon aria-hidden="true" size={18} />
					{showFilters ? "Ocultar filtros" : `Filtros${active > 0 ? ` (${active})` : ""}`}
				</Button>
			</div>
			<div
				id={gridId}
				className={cx(
					"grid-cols-1 gap-3 sm:grid-cols-2 md:grid lg:grid-cols-4 xl:grid-cols-8",
					showFilters ? "grid" : "hidden",
				)}
			>
				<Select
					label="Sede"
					placeholder="Todas"
					options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
					value={filters.siteId ?? ""}
					onChange={(e) =>
						onChange({ siteId: e.target.value || undefined, unitId: undefined, crewId: undefined })
					}
				/>
				<Select
					label="Servicio"
					placeholder="Todos"
					options={unitOptions}
					value={filters.unitId ?? ""}
					onChange={(e) => onChange({ unitId: e.target.value || undefined })}
				/>
				<Select
					label="Cuadrilla"
					placeholder="Todas"
					options={crewOptions}
					value={filters.crewId ?? ""}
					onChange={(e) => onChange({ crewId: e.target.value || undefined })}
				/>
				<Select
					label="Estado"
					options={STATUS_PRESETS.map(({ value, label }) => ({ value, label }))}
					value={presetOf(filters.statuses)}
					onChange={(e) =>
						onChange({ statuses: STATUS_PRESETS.find((p) => p.value === e.target.value)?.statuses })
					}
				/>
				<Select
					label="Tipo"
					placeholder="Todos"
					options={WORK_ORDER_KINDS.map((k) => ({ value: k, label: WORK_ORDER_KIND_LABELS[k] }))}
					value={filters.kind ?? ""}
					onChange={(e) => onChange({ kind: (e.target.value || undefined) as Filters["kind"] })}
				/>
				<Field
					label="Desde"
					type="date"
					value={filters.from ?? ""}
					onChange={(e) => onChange({ from: e.target.value || undefined })}
				/>
				<Field
					label="Hasta"
					type="date"
					value={filters.to ?? ""}
					onChange={(e) => onChange({ to: e.target.value || undefined })}
				/>
				<Field
					label="Buscar"
					placeholder="Código de OD o activo"
					value={filters.q ?? ""}
					onChange={(e) => onChange({ q: e.target.value || undefined })}
				/>
			</div>
			<div className={cx("flex-wrap items-center gap-4 md:flex", showFilters ? "flex" : "hidden")}>
				<Checkbox
					label="Solo sin asignar"
					checked={filters.unassigned === true}
					onChange={(checked) => onChange({ unassigned: checked || undefined })}
				/>
				<Button variant="quiet" onClick={onReset}>
					Limpiar filtros
				</Button>
			</div>
		</section>
	);
}

// ── Tabla virtualizada ─────────────────────────────────────────────────

function windowText(o: OrderItem) {
	return `${formatTime(o.windowStart)}–${formatTime(o.windowEnd)}`;
}

function Assigned({ o }: { o: OrderItem }) {
	if (!o.crewName && !o.assigneeName) return <span className="text-graphite">Sin asignar</span>;
	return (
		<span className="flex flex-col">
			{o.crewName && <span>{o.crewName}</span>}
			{o.assigneeName && <span className="text-graphite">{o.assigneeName}</span>}
		</span>
	);
}

function Overdue({ o }: { o: OrderItem }) {
	if (!isOverdue(o.status, o.windowEnd, new Date())) return null;
	return (
		<span className="inline-flex items-center gap-1 text-xs font-semibold text-fail-strong">
			<WarningIcon aria-hidden="true" size={14} weight="fill" />
			Vencida
		</span>
	);
}

function SortHeader({
	label,
	sort,
	filters,
	onSort,
	className,
}: {
	label: string;
	sort: WorkOrderQuery["sort"];
	filters: Filters;
	onSort: (s: WorkOrderQuery["sort"]) => void;
	className?: string;
}) {
	const active = filters.sort === sort;
	const Icon = filters.dir === "desc" ? CaretDownIcon : CaretUpIcon;
	return (
		<th
			scope="col"
			aria-sort={active ? (filters.dir === "desc" ? "descending" : "ascending") : "none"}
			className={cx("py-2 pr-3", className)}
		>
			<button
				type="button"
				onClick={() => onSort(sort)}
				className="inline-flex items-center gap-1 uppercase hover:text-ink"
			>
				{label}
				{active && <Icon aria-hidden="true" size={12} weight="bold" />}
			</button>
		</th>
	);
}

function OrderTable({
	items,
	filters,
	onSort,
	selectable,
	selected,
	setSelected,
	onOpen,
	hasMore,
	loadMore,
	loadingMore,
}: {
	items: OrderItem[];
	filters: Filters;
	onSort: (s: WorkOrderQuery["sort"]) => void;
	selectable: boolean;
	selected: Set<string>;
	setSelected: (s: Set<string>) => void;
	onOpen: (id: string) => void;
	hasMore: boolean;
	loadMore: () => void;
	loadingMore: boolean;
}) {
	const parentRef = useRef<HTMLDivElement>(null);
	const virtualizer = useVirtualizer({
		count: items.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => ROW_HEIGHT,
		overscan: 12,
	});
	const rows = virtualizer.getVirtualItems();
	const last = rows.at(-1);
	const nearEnd = Boolean(last && last.index >= items.length - 20);
	useEffect(() => {
		if (nearEnd && hasMore && !loadingMore) loadMore();
	}, [nearEnd, hasMore, loadingMore, loadMore]);
	const padTop = rows[0]?.start ?? 0;
	const padBottom = virtualizer.getTotalSize() - (last?.end ?? 0);
	const selectableItems = items.filter((o) => o.status === "scheduled" || o.status === "assigned");
	const allSelected =
		selectableItems.length > 0 && selectableItems.every((o) => selected.has(o.id));
	const toggle = (id: string) => {
		const next = new Set(selected);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		setSelected(next);
	};

	return (
		<div
			ref={parentRef}
			tabIndex={0}
			role="region"
			aria-label="Órdenes"
			className="hidden max-h-[calc(100dvh-22rem)] min-h-80 overflow-auto rounded-md border border-rule bg-paper focus-visible:outline-2 focus-visible:outline-ink md:block"
		>
			<table className="w-full border-collapse text-left text-sm" aria-rowcount={items.length + 1}>
				<thead className="sticky top-0 z-10 bg-paper-sunk">
					<tr className="border-b border-ink text-xs font-semibold tracking-wide text-graphite">
						{selectable && (
							<th scope="col" className="w-14 py-2 pr-2 pl-4">
								<input
									type="checkbox"
									aria-label="Seleccionar todas las órdenes cargadas que aún no empiezan"
									className="size-5 accent-ink"
									checked={allSelected}
									onChange={() =>
										setSelected(allSelected ? new Set() : new Set(selectableItems.map((o) => o.id)))
									}
								/>
							</th>
						)}
						<SortHeader
							label="Fecha"
							sort="date"
							filters={filters}
							onSort={onSort}
							className={selectable ? "" : "pl-4"}
						/>
						<SortHeader label="Orden" sort="code" filters={filters} onSort={onSort} />
						<SortHeader label="Activo" sort="asset" filters={filters} onSort={onSort} />
						<th scope="col" className="py-2 pr-3 uppercase">
							Servicio
						</th>
						<th scope="col" className="py-2 pr-3 uppercase">
							Tipo
						</th>
						<SortHeader label="Estado" sort="status" filters={filters} onSort={onSort} />
						<th scope="col" className="py-2 pr-4 uppercase">
							Asignada a
						</th>
					</tr>
				</thead>
				<tbody>
					{padTop > 0 && (
						<tr aria-hidden="true">
							<td style={{ height: padTop }} />
						</tr>
					)}
					{rows.map((row) => {
						const o = items[row.index];
						if (!o) return null;
						const editable = o.status === "scheduled" || o.status === "assigned";
						return (
							<tr
								key={o.id}
								aria-rowindex={row.index + 2}
								aria-selected={selectable ? selected.has(o.id) : undefined}
								className={cx(
									"border-b border-rule align-middle",
									selected.has(o.id) && "bg-highlight",
								)}
								style={{ height: ROW_HEIGHT }}
							>
								{selectable && (
									<td className="pl-4">
										<input
											type="checkbox"
											aria-label={`Seleccionar ${o.code}`}
											className="size-5 accent-ink"
											checked={selected.has(o.id)}
											disabled={!editable}
											onChange={() => toggle(o.id)}
										/>
									</td>
								)}
								<td className={cx("pr-3 whitespace-nowrap tabular-nums", !selectable && "pl-4")}>
									<span className="flex flex-col">
										<span>{formatDate(`${o.scheduledDate}T12:00:00Z`)}</span>
										<span className="text-xs text-graphite">{windowText(o)}</span>
									</span>
								</td>
								<td className="pr-3">
									<button
										type="button"
										onClick={() => onOpen(o.id)}
										className="font-mono font-semibold whitespace-nowrap text-brand underline-offset-2 hover:underline"
									>
										{o.code}
									</button>
								</td>
								<td className="pr-3">
									<span className="flex flex-col">
										<span className="font-mono text-xs font-semibold whitespace-nowrap">
											{o.assetCode}
										</span>
										<span className="line-clamp-1">{o.assetName}</span>
									</span>
								</td>
								<td className="pr-3">{o.unitName}</td>
								<td className="pr-3 whitespace-nowrap">
									{WORK_ORDER_KIND_LABELS[o.kind]}
									{o.priority < 3 && (
										<span className="block text-xs text-graphite">
											Prioridad {PRIORITY_LABELS[o.priority].toLowerCase()}
										</span>
									)}
								</td>
								<td className="pr-3">
									<span className="flex flex-col items-start gap-1">
										<OrderStateBadge status={o.status} />
										<Overdue o={o} />
									</span>
								</td>
								<td className="pr-4">
									<Assigned o={o} />
								</td>
							</tr>
						);
					})}
					{padBottom > 0 && (
						<tr aria-hidden="true">
							<td style={{ height: padBottom }} />
						</tr>
					)}
				</tbody>
			</table>
			{loadingMore && <p className="p-3 text-sm text-graphite">Cargando más órdenes…</p>}
		</div>
	);
}

/** En teléfono, una tarjeta por orden (la tabla no cabe). */
function OrderCards({ items, onOpen }: { items: OrderItem[]; onOpen: (id: string) => void }) {
	return (
		<ul className="flex flex-col border-t border-ink md:hidden">
			{items.map((o) => (
				<li key={o.id} className="border-b border-rule">
					<button
						type="button"
						onClick={() => onOpen(o.id)}
						className="flex w-full flex-col gap-1.5 py-3 text-left"
					>
						<span className="flex flex-wrap items-center justify-between gap-2">
							<span className="font-mono text-sm font-semibold">{o.assetCode}</span>
							<OrderStateBadge status={o.status} />
						</span>
						<span className="text-sm">{o.assetName}</span>
						<CardMeta>
							{formatDate(`${o.scheduledDate}T12:00:00Z`)} · {windowText(o)} · {o.unitName}
						</CardMeta>
						<CardMeta>
							{o.code} · {o.crewName ?? o.assigneeName ?? "Sin asignar"}
						</CardMeta>
						<Overdue o={o} />
					</button>
				</li>
			))}
		</ul>
	);
}

const CardMeta = ({ children }: { children: ReactNode }) => (
	<span className="text-xs text-graphite tabular-nums">{children}</span>
);
