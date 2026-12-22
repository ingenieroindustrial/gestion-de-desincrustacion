import { CaretDownIcon, CaretUpIcon, DownloadSimpleIcon, FunnelIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Role } from "../../../shared/auth/roles.ts";
import { formatDate, formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { WORK_ORDER_KIND_LABELS } from "../../../shared/schemas/scheduling.ts";
import type { WorkOrderQuery } from "../../../shared/schemas/work-orders.ts";
import { dueLabel, todayInBogota } from "../../../shared/work-order/overdue.ts";
import { isPending } from "../../../shared/work-order/states.ts";
import { ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { SkeletonList, step } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { RoundBadge } from "../../ui/RoundBadge.tsx";
import { Select } from "../../ui/Select.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { type OrderItem, useOrders } from "./api.ts";
import { BulkBar, type BulkResult, BulkResultMessage } from "./BulkBar.tsx";
import { ClassPicker, PlaceSelects, TeamTag } from "./filters.tsx";
import { OrderDialog } from "./OrderDialogs.tsx";

type Filters = Partial<WorkOrderQuery>;

const STATUS_FILTERS = [
	{ value: "pending", label: "Pendientes", patch: { statuses: ["scheduled"], overdue: undefined } },
	{ value: "overdue", label: "Vencidas", patch: { statuses: undefined, overdue: true } },
	{ value: "done", label: "Realizadas", patch: { statuses: ["done"], overdue: undefined } },
	{ value: "closed", label: "Cerradas", patch: { statuses: ["closed"], overdue: undefined } },
	{
		value: "cancelled",
		label: "Canceladas",
		patch: { statuses: ["cancelled"], overdue: undefined },
	},
	{ value: "all", label: "Todas", patch: { statuses: undefined, overdue: undefined } },
] as const satisfies ReadonlyArray<{
	value: string;
	label: string;
	patch: { statuses: readonly OrderItem["status"][] | undefined; overdue: true | undefined };
}>;

const DEFAULT_FILTERS: Filters = { statuses: ["scheduled"], sort: "date", dir: "asc" };
const ROW_HEIGHT = 64;

const statusOf = (f: Filters) =>
	f.overdue
		? "overdue"
		: (STATUS_FILTERS.find((s) => !s.patch.overdue && s.patch.statuses?.[0] === f.statuses?.[0])
				?.value ?? "all");

/** Órdenes ya programadas: consultar, mover, cancelar y abrir la ronda de cada una. */
export function OrdersPage({ roles }: { roles: Role[] }) {
	const canWrite = roles.some((r) => r === "coordinator" || r === "biomedical" || r === "admin");
	const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [openId, setOpenId] = useState<string | null>(null);
	const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
	const [showFilters, setShowFilters] = useState(false);
	const gridId = useId();
	const orders = useOrders(filters);
	const items = useMemo(() => orders.data?.pages.flatMap((p) => p.items) ?? [], [orders.data]);
	const total = orders.data?.pages[0]?.total ?? 0;
	const open = items.find((o) => o.id === openId) ?? null;
	const active = (["floorId", "unitId", "from", "to", "q"] as const).filter(
		(k) => filters[k],
	).length;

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
				guide="orders"
				title="Órdenes"
				eyebrow="Lo que ya está programado"
				actions={
					<Link
						to="/programacion/exportar"
						search={{
							siteId: filters.siteId,
							unitId: filters.unitId,
							from: filters.from,
							to: filters.to,
						}}
						className={buttonClasses("quiet")}
					>
						<DownloadSimpleIcon aria-hidden="true" size={18} />
						Exportar
					</Link>
				}
			>
				<span className="leading-7">
					Todas las órdenes son de <TeamTag />
				</span>
			</PageHeader>
			<div className="flex flex-col gap-5 px-4 py-6 md:px-8">
				<section aria-label="Filtros" className="flex flex-col gap-4">
					<div className="controls flex flex-wrap items-end justify-between gap-3">
						<ClassPicker
							value={filters.assetClass}
							onChange={(assetClass) => update({ assetClass })}
						/>
						<Button
							variant="secondary"
							className="md:hidden"
							aria-expanded={showFilters}
							aria-controls={gridId}
							onClick={() => setShowFilters((v) => !v)}
							icon={<FunnelIcon size={18} />}
						>
							{showFilters ? "Ocultar filtros" : `Filtros${active > 0 ? ` (${active})` : ""}`}
						</Button>
					</div>
					<div
						id={gridId}
						className={cx(
							"grid-cols-2 gap-3 md:grid md:grid-cols-4 xl:grid-cols-7",
							showFilters ? "rise grid" : "hidden",
						)}
					>
						<Select
							label="Estado"
							options={STATUS_FILTERS.map(({ value, label }) => ({ value, label }))}
							value={statusOf(filters)}
							onChange={(e) => {
								const patch = STATUS_FILTERS.find((s) => s.value === e.target.value)?.patch;
								if (patch)
									update({
										overdue: patch.overdue,
										statuses: patch.statuses ? [...patch.statuses] : undefined,
									});
							}}
						/>
						<PlaceSelects value={filters} onChange={update} />
						<Field
							label="Desde"
							type="date"
							value={filters.from ?? ""}
							onChange={(e) => update({ from: e.target.value || undefined })}
						/>
						<Field
							label="Hasta"
							type="date"
							value={filters.to ?? ""}
							onChange={(e) => update({ to: e.target.value || undefined })}
						/>
						<Field
							className="col-span-2 md:col-span-1"
							label="Buscar"
							type="search"
							placeholder="Código o nombre"
							value={filters.q ?? ""}
							onChange={(e) => update({ q: e.target.value || undefined })}
						/>
					</div>
				</section>

				<div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
					<p className="text-sm text-graphite" aria-live="polite">
						{orders.isPending
							? "Cargando órdenes…"
							: `${formatInteger(total)} ${total === 1 ? "orden" : "órdenes"}`}
					</p>
					{(active > 0 || statusOf(filters) !== "pending" || filters.assetClass) && (
						<Button
							variant="quiet"
							onClick={() =>
								update({
									...DEFAULT_FILTERS,
									siteId: undefined,
									floorId: undefined,
									unitId: undefined,
									assetClass: undefined,
									overdue: undefined,
									from: undefined,
									to: undefined,
									q: undefined,
								})
							}
						>
							Limpiar filtros
						</Button>
					)}
				</div>

				{canWrite && selected.size > 0 && (
					<BulkBar
						ids={[...selected]}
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
				) : orders.isPending ? (
					<SkeletonList label="Cargando órdenes…" />
				) : items.length === 0 ? (
					<EmptyState
						title="No hay órdenes con estos filtros"
						action={
							<Link to="/programacion" className={buttonClasses("secondary")}>
								Ir a Programación
							</Link>
						}
					>
						Cambie el estado o las fechas, o genere la programación del mes.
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
							<div className="controls lg:hidden">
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
		</>
	);
}

// ── Tabla virtualizada ─────────────────────────────────────────────────

/** Fecha programada y, si sigue pendiente, cuánto falta o cuánto lleva vencida. */
function When({ o }: { o: OrderItem }) {
	const today = todayInBogota();
	return (
		<span className="flex flex-col">
			<time dateTime={o.scheduledDate} className="font-mono text-sm font-semibold">
				{formatIsoDay(o.scheduledDate)}
			</time>
			<span
				className={cx(
					"text-xs",
					isPending(o.status) && o.scheduledDate < today
						? "font-semibold text-fail-strong"
						: "text-graphite",
				)}
			>
				{isPending(o.status)
					? dueLabel(o.scheduledDate, today)
					: o.doneAt
						? `Realizada el ${formatDate(o.doneAt)}`
						: WORK_ORDER_KIND_LABELS[o.kind]}
			</span>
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
	const selectableItems = items.filter((o) => isPending(o.status));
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
			className="hidden surface relative max-h-[calc(100dvh-20rem)] min-h-96 overflow-auto focus-visible:outline-2 focus-visible:outline-ink lg:block"
		>
			<table className="w-full border-collapse text-left text-sm" aria-rowcount={items.length + 1}>
				<thead className="sticky top-0 z-10 bg-paper-sunk">
					<tr className="border-b border-ink text-xs font-semibold tracking-wide text-graphite">
						{selectable && (
							<th scope="col" className="w-14 py-2 pr-2 pl-4">
								<input
									type="checkbox"
									aria-label="Seleccionar todas las órdenes cargadas que siguen pendientes"
									className="size-5 accent-ink"
									checked={allSelected}
									onChange={() =>
										setSelected(allSelected ? new Set() : new Set(selectableItems.map((o) => o.id)))
									}
								/>
							</th>
						)}
						<SortHeader
							label="Fecha programada"
							sort="date"
							filters={filters}
							onSort={onSort}
							className={selectable ? "" : "pl-4"}
						/>
						<SortHeader
							label="Habitación o equipo"
							sort="asset"
							filters={filters}
							onSort={onSort}
						/>
						<th scope="col" className="py-2 pr-3 uppercase">
							Servicio
						</th>
						<SortHeader label="Estado" sort="status" filters={filters} onSort={onSort} />
						<SortHeader label="Orden" sort="code" filters={filters} onSort={onSort} />
						<th scope="col" className="py-2 pr-4">
							<span className="sr-only">Ronda</span>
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
						const editable = isPending(o.status);
						return (
							<tr
								key={o.id}
								aria-rowindex={row.index + 2}
								aria-selected={selectable ? selected.has(o.id) : undefined}
								className={cx(
									"border-b border-rule align-middle transition-colors hover:bg-paper-sunk/60",
									selected.has(o.id) && "bg-highlight hover:bg-highlight",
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
								<td className={cx("pr-3 whitespace-nowrap", !selectable && "pl-4")}>
									<When o={o} />
								</td>
								<td className="pr-3">
									<span className="flex flex-col">
										<span className="font-mono text-sm font-semibold whitespace-nowrap">
											{o.assetCode}
										</span>
										<span className="line-clamp-1 text-xs text-graphite">{o.assetName}</span>
									</span>
								</td>
								<td className="pr-3">
									<span className="flex flex-col">
										<span className="line-clamp-1 font-semibold">{o.unitName}</span>
										<span className="text-xs text-graphite">{o.floorName}</span>
									</span>
								</td>
								<td className="pr-3">
									<span className="flex flex-col items-start gap-1">
										<OrderStateBadge status={o.status} scheduledDate={o.scheduledDate} />
										{o.status === "done" && (
											<RoundBadge round={o.round} signatures={o.signatures} />
										)}
									</span>
								</td>
								<td className="pr-3">
									<button
										type="button"
										onClick={() => onOpen(o.id)}
										className="min-h-9 cursor-pointer font-mono text-sm font-semibold whitespace-nowrap text-brand underline-offset-2 hover:underline"
									>
										{o.code}
									</button>
								</td>
								<td className="pr-4 text-right">
									{o.status !== "cancelled" && (
										<Link to="/ronda/$id" params={{ id: o.id }} className={buttonClasses("quiet")}>
											Ronda<span className="sr-only"> de {o.assetCode}</span>
										</Link>
									)}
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
		<ul className="flex flex-col gap-3 md:grid md:grid-cols-2 lg:hidden">
			{items.map((o, i) => (
				<li key={o.id} className="rise" style={step(i)}>
					<button
						type="button"
						onClick={() => onOpen(o.id)}
						className="surface lift grid h-full w-full grid-cols-[1fr_auto] items-start gap-x-3 gap-y-0.5 p-4 text-left"
					>
						<span className="font-mono font-semibold">{o.assetCode}</span>
						<OrderStateBadge status={o.status} scheduledDate={o.scheduledDate} />
						<span className="col-span-2 text-sm">{o.assetName}</span>
						<span className="col-span-2 text-sm text-graphite">
							{o.unitName} · {o.floorName}
						</span>
						<span className="col-span-2 flex items-end justify-between gap-3 self-end border-t border-rule pt-3 mt-2.5">
							<When o={o} />
							{o.status !== "cancelled" && <RoundBadge round={o.round} signatures={o.signatures} />}
						</span>
					</button>
				</li>
			))}
		</ul>
	);
}
