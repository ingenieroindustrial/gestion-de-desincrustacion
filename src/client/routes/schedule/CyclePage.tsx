import {
	CalendarPlusIcon,
	CheckCircleIcon,
	ClockIcon,
	DownloadSimpleIcon,
	ListChecksIcon,
	MinusCircleIcon,
	PlusIcon,
	ProhibitIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { formatDate, formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { uuidv7 } from "../../../shared/ids.ts";
import {
	canCancelCycle,
	canOpenCycle,
	cycleEnd,
	cycleLength,
	proposedStart,
	workingDaysBetween,
} from "../../../shared/scheduling/cycle.ts";
import { addDays } from "../../../shared/schemas/work-orders.ts";
import { queryClient, rolesOf, useSession } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { SkeletonList } from "../../ui/motion.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Select } from "../../ui/Select.tsx";
import { type Site, useCatalogList } from "../catalog/api.ts";
import { PageHeader } from "../common/PageHeader.tsx";
import {
	type CycleContext,
	type CycleItem,
	ORDERS_KEY,
	useCycleCalendar,
	useCycleContext,
} from "./api.ts";
import { AreaFilters, type AreaPlace, inPlace } from "./AreaFilters.tsx";
import { type AreaEntry, type EntryState, areaEntries } from "./cycle-model.ts";
import { areaCount, cycleRange } from "./cycle-text.ts";
import { CycleCalendar } from "./CycleCalendar.tsx";
import { CycleSummary } from "./CycleSummary.tsx";
import { TeamTag } from "./filters.tsx";
import { NewOrderDialog } from "./OrderDialogs.tsx";
import { BATCHES_KEY, cancelCycle } from "./plans/api.ts";

interface Notice {
	title: string;
	text?: string;
}

type Layout = "calendar" | "list";

const refresh = () => queryClient.invalidateQueries({ queryKey: ORDERS_KEY });

/** Programación por ciclos (ADR 0046): abrir el ciclo, ver qué falta y ajustar sus áreas. */
export function CyclePage() {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const [chosenSite, setChosenSite] = useState("");
	const siteId = chosenSite || (sites.data?.[0]?.id ?? "");
	const [cycleId, setCycleId] = useState("");
	/** Orden puntual: abierta desde un día del calendario ya trae sede y fecha. */
	const [creating, setCreating] = useState<{ siteId: string; date: string } | true | null>(null);
	const [layout, setLayout] = useState<Layout>("calendar");
	// Vive aquí porque al abrir un ciclo el tablero se monta de nuevo.
	const [notice, setNotice] = useState<Notice | null>(null);
	const context = useCycleContext(siteId, cycleId || undefined);

	return (
		<>
			<PageHeader
				guide="schedule"
				title="Programación"
				eyebrow="Ciclo de desincrustación"
				actions={
					<>
						<Link to="/programacion/inventario" className={buttonClasses("secondary")}>
							<ListChecksIcon aria-hidden="true" size={18} />
							Inventario de áreas
						</Link>
						<Link
							to="/programacion/exportar"
							search={{ siteId: siteId || undefined }}
							className={buttonClasses("quiet")}
						>
							<DownloadSimpleIcon aria-hidden="true" size={18} />
							Exportar
						</Link>
						<Link to="/programacion/lotes" className={buttonClasses("quiet")}>
							Historial
						</Link>
						<Button
							variant="secondary"
							icon={<PlusIcon size={18} />}
							onClick={() => setCreating(true)}
						>
							Orden puntual
						</Button>
					</>
				}
			>
				<span className="leading-7">
					<TeamTag /> puede hacer cualquier área cualquier día antes del cierre.
				</span>
			</PageHeader>
			<div className="flex flex-col gap-6 px-4 py-6 md:px-8">
				{siteId && (
					<div className="controls flex flex-wrap items-end gap-3">
						<Select
							label="Sede"
							options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
							value={siteId}
							onChange={(e) => {
								setChosenSite(e.target.value);
								setCycleId("");
								setNotice(null);
							}}
						/>
						{(context.data?.cycles.length ?? 0) > 1 && (
							<Select
								label="Ciclo"
								className="wide"
								options={(context.data?.cycles ?? []).map((c) => ({
									value: c.id,
									label: cycleRange(c),
								}))}
								value={context.data?.cycle?.id ?? ""}
								onChange={(e) => {
									setCycleId(e.target.value);
									setNotice(null);
								}}
							/>
						)}
					</div>
				)}
				{context.isError ? (
					<Message tone="fail" title="No se pudo cargar el ciclo">
						{context.error instanceof ApiProblem
							? context.error.problem.detail
							: "Intenta de nuevo."}
					</Message>
				) : context.data ? (
					<CycleBoard
						key={`${siteId}:${context.data.cycle?.id ?? ""}`}
						siteId={siteId}
						context={context.data}
						notice={notice}
						setNotice={setNotice}
						layout={layout}
						setLayout={setLayout}
						onCreate={(date) => setCreating({ siteId, date })}
						onOpened={() => setCycleId("")}
					/>
				) : sites.isSuccess && !siteId ? (
					<EmptyState title="Aún no hay sedes">
						Crea la sede y sus áreas en el catálogo para poder programar.
					</EmptyState>
				) : (
					<SkeletonList label="Cargando el ciclo…" rows={6} />
				)}
			</div>
			<NewOrderDialog
				open={creating !== null}
				onClose={() => setCreating(null)}
				initial={creating === true || creating === null ? undefined : creating}
			/>
		</>
	);
}

function CycleBoard({
	siteId,
	context,
	notice,
	setNotice,
	layout,
	setLayout,
	onCreate,
	onOpened,
}: {
	siteId: string;
	context: CycleContext;
	notice: Notice | null;
	setNotice: (notice: Notice | null) => void;
	layout: Layout;
	setLayout: (layout: Layout) => void;
	onCreate: (date: string) => void;
	onOpened: () => void;
}) {
	const { cycle, cycles, today } = context;
	const last = cycles[0] ?? null;
	const isLast = cycle !== null && cycle.id === last?.id;
	/** Solo el último ciclo, mientras no cierre, admite agregar y quitar áreas. */
	const editable = isLast && cycle.endsOn >= today;
	const entries = useMemo(() => areaEntries(context), [context]);
	const [view, setView] = useState<EntryState>("pending");
	const [place, setPlace] = useState<AreaPlace>({});
	const [dialog, setDialog] = useState<"open" | "close" | "cancel" | null>(null);
	const [removing, setRemoving] = useState<AreaEntry | null>(null);
	const mayCancel = canCancelCycle(rolesOf(useSession()));
	const included = context.areas.filter((a) => a.included).length;

	const add = useMutation({
		mutationFn: (assetIds: string[]) =>
			api<{ added: number }>(`/cycles/${cycle?.id}/areas`, {
				method: "POST",
				body: { assetIds },
				headers: { "idempotency-key": uuidv7() },
			}),
		onMutate: () => setNotice(null),
		onSuccess: async (r) => {
			await refresh();
			setNotice({
				title: `${areaCount(r.added)} ${r.added === 1 ? "entró" : "entraron"} al ciclo`,
			});
		},
	});

	const openDialog = (
		<OpenCycleDialog
			open={dialog === "open"}
			siteId={siteId}
			context={context}
			areas={included}
			onClose={() => setDialog(null)}
			onDone={(r) => {
				setDialog(null);
				onOpened();
				setNotice({
					title: `Ciclo abierto con ${areaCount(r.areas)}`,
					...(r.carriedOver > 0
						? { text: `${areaCount(r.carriedOver)} sin realizar pasaron a este ciclo.` }
						: {}),
				});
			}}
		/>
	);
	const openButton = (
		<Button
			size="field"
			icon={<CalendarPlusIcon size={20} />}
			onClick={() => setDialog("open")}
			disabled={included === 0}
		>
			{last ? "Abrir ciclo siguiente" : "Abrir ciclo"}
		</Button>
	);

	if (!cycle)
		return (
			<>
				{notice && (
					<Message tone="ok" title={notice.title}>
						{notice.text}
					</Message>
				)}
				<EmptyState title="Aún no hay un ciclo abierto" action={openButton}>
					{included === 0
						? "Primero agrega áreas en el inventario."
						: `Al abrirlo entran las ${areaCount(included)} de la sede y se pueden marcar en Seguimiento cualquier día.`}
				</EmptyState>
				{openDialog}
			</>
		);

	const placed = entries.filter((e) => inPlace(e.area, place));
	const count = (s: EntryState) => placed.filter((e) => e.state === s).length;
	const shown = placed.filter((e) => e.state === view);
	const canOpen = isLast && canOpenCycle(last, today);
	const pendingLabel = editable ? "Pendientes" : "Sin realizar";

	return (
		<>
			<CycleSummary progress={context}>
				{isLast && (
					<div className="controls mt-2 flex flex-wrap gap-2">
						{canOpen && openButton}
						{!canOpen && (
							<Button variant="secondary" onClick={() => setDialog("close")}>
								Cambiar fecha de cierre
							</Button>
						)}
						{mayCancel && (
							<Button
								variant="quiet"
								icon={<ProhibitIcon size={18} />}
								onClick={() => setDialog("cancel")}
							>
								Anular ciclo
							</Button>
						)}
					</div>
				)}
			</CycleSummary>

			{notice && (
				<Message tone="ok" title={notice.title}>
					{notice.text}
				</Message>
			)}
			{add.error && (
				<Message tone="fail" title="No se agregó al ciclo">
					{add.error instanceof ApiProblem ? add.error.problem.detail : "Intenta de nuevo."}
				</Message>
			)}

			<div className="controls flex">
				<Segmented<Layout>
					legend="Vista"
					hideLegend
					size="field"
					value={layout}
					onChange={setLayout}
					options={[
						{ value: "calendar", label: "Calendario" },
						{ value: "list", label: "Lista de áreas" },
					]}
				/>
			</div>

			{layout === "calendar" ? (
				<CalendarView siteId={siteId} cycleId={cycle.id} onCreate={onCreate} />
			) : (
				<>
					<div className="flex flex-col gap-3">
						<Segmented<EntryState>
							legend="Estado"
							hideLegend
							size="field"
							value={view}
							onChange={setView}
							options={[
								{ value: "pending", label: pendingLabel, count: formatInteger(count("pending")) },
								{ value: "done", label: "Realizadas", count: formatInteger(count("done")) },
								...(editable
									? [
											{
												value: "out" as const,
												label: "Fuera del ciclo",
												count: formatInteger(count("out")),
											},
										]
									: []),
							]}
						/>
						<AreaFilters areas={entries.map((e) => e.area)} value={place} onChange={setPlace} />
					</div>

					{shown.length === 0 ? (
						<EmptyState
							title={
								view === "pending"
									? "No falta ninguna área"
									: view === "done"
										? "Aún no hay áreas realizadas"
										: "Todas las áreas están en el ciclo"
							}
						>
							{placed.length < entries.length
								? "Cambia el piso, el servicio o la búsqueda."
								: undefined}
						</EmptyState>
					) : (
						<section aria-label="Áreas del ciclo" className="surface overflow-hidden">
							{view === "out" && (
								<header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-paper-sunk/70 px-4 py-3">
									<p className="text-sm text-graphite">
										Áreas nuevas, quitadas o marcadas «Solo a mano» en el inventario.
									</p>
									<Button
										variant="secondary"
										disabled={add.isPending}
										onClick={() => add.mutate(shown.map((e) => e.area.id))}
									>
										{shown.length === 1 ? "Agregar esta área" : `Agregar las ${shown.length}`}
									</Button>
								</header>
							)}
							<ul className="divide-y divide-rule">
								{shown.map((e) => (
									<EntryRow
										key={e.area.id}
										entry={e}
										overdue={cycle.endsOn < today}
										busy={add.isPending}
										onAdd={editable ? () => add.mutate([e.area.id]) : null}
										onRemove={
											editable
												? () => {
														setNotice(null);
														setRemoving(e);
													}
												: null
										}
									/>
								))}
							</ul>
						</section>
					)}
				</>
			)}

			{openDialog}
			<CloseDateDialog
				open={dialog === "close"}
				cycle={cycle}
				today={today}
				onClose={() => setDialog(null)}
				onDone={(endsOn) => {
					setDialog(null);
					setNotice({ title: `El ciclo cierra el ${formatIsoDay(endsOn)}` });
				}}
			/>
			{isLast && last && (
				<CancelCycleDialog
					open={dialog === "cancel"}
					cycle={last}
					onClose={() => setDialog(null)}
					onDone={(kept) => {
						setDialog(null);
						onOpened();
						setNotice({
							title: `Se anuló el ciclo del ${cycleRange(last)}`,
							...(kept > 0
								? {
										text: `${areaCount(kept)} ya ${kept === 1 ? "realizada conserva" : "realizadas conservan"} su registro y su informe.`,
									}
								: {}),
						});
					}}
				/>
			)}
			<RemoveDialog
				entry={removing}
				onClose={() => setRemoving(null)}
				onDone={(code) => {
					setRemoving(null);
					setNotice({ title: `${code} salió del ciclo` });
				}}
			/>
		</>
	);
}

function CalendarView({
	siteId,
	cycleId,
	onCreate,
}: {
	siteId: string;
	cycleId: string;
	onCreate: (date: string) => void;
}) {
	const calendar = useCycleCalendar(siteId, cycleId);
	if (calendar.isError)
		return (
			<Message tone="fail" title="No se pudo cargar el calendario">
				{calendar.error instanceof ApiProblem ? calendar.error.problem.detail : "Intenta de nuevo."}
			</Message>
		);
	return calendar.data ? (
		<CycleCalendar detailed data={calendar.data} onCreate={onCreate} />
	) : (
		<SkeletonList label="Cargando el calendario…" rows={6} />
	);
}

function EntryRow({
	entry: { area, order, state },
	overdue,
	busy,
	onAdd,
	onRemove,
}: {
	entry: AreaEntry;
	overdue: boolean;
	busy: boolean;
	onAdd: (() => void) | null;
	onRemove: (() => void) | null;
}) {
	const { Icon, tone, label } =
		state === "done"
			? { Icon: CheckCircleIcon, tone: "text-ok", label: "Realizada" }
			: state === "out"
				? { Icon: MinusCircleIcon, tone: "text-graphite", label: "Fuera del ciclo" }
				: overdue
					? { Icon: WarningIcon, tone: "text-fail-strong", label: "Sin realizar" }
					: { Icon: ClockIcon, tone: "text-pending", label: "Pendiente" };
	return (
		<li className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]">
			<span className="flex min-w-0 flex-col">
				<span className="font-mono text-sm font-semibold">{area.code}</span>
				<span className="text-sm lg:truncate">{area.name}</span>
			</span>
			<span className="flex min-w-0 flex-col text-sm max-lg:col-start-1">
				<span className="truncate font-semibold max-lg:font-normal max-lg:text-graphite">
					{area.unitName}
				</span>
				<span className="text-xs text-graphite">{area.floorName}</span>
			</span>
			<span className="flex min-w-0 flex-col text-sm max-lg:col-start-1">
				<span className={cx("inline-flex items-center gap-1.5 font-semibold", tone)}>
					<Icon aria-hidden="true" size={16} weight="fill" className="shrink-0" />
					{label}
					{order?.doneAt && ` el ${formatDate(order.doneAt)}`}
				</span>
				<span className="text-xs text-graphite">
					{state === "done"
						? order?.doneByName && `Marcada por ${order.doneByName}`
						: area.lastVisit
							? `Última visita: ${formatIsoDay(area.lastVisit)}`
							: "Sin visitas anteriores"}
				</span>
			</span>
			<span className="flex justify-end max-lg:col-start-2 max-lg:row-span-3 max-lg:row-start-1 lg:min-w-28">
				{state === "done" && order && (
					<Link
						to="/ronda/$id"
						params={{ id: order.id }}
						className={cx(buttonClasses("quiet"), "min-h-11")}
					>
						Ronda<span className="sr-only"> de {area.code}</span>
					</Link>
				)}
				{state === "out" && onAdd && (
					<Button variant="quiet" className="min-h-11" onClick={onAdd} disabled={busy}>
						Agregar<span className="sr-only"> {area.code}</span>
					</Button>
				)}
				{state === "pending" && onRemove && (
					<Button variant="quiet" className="min-h-11" onClick={onRemove}>
						Quitar<span className="sr-only"> {area.code}</span>
					</Button>
				)}
			</span>
		</li>
	);
}

function OpenCycleDialog({
	open,
	siteId,
	context,
	areas,
	onClose,
	onDone,
}: {
	open: boolean;
	siteId: string;
	context: CycleContext;
	areas: number;
	onClose: () => void;
	onDone: (r: { areas: number; carriedOver: number }) => void;
}) {
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title={context.cycles.length > 0 ? "Abrir ciclo siguiente" : "Abrir ciclo"}
			description={`Entran ${areaCount(areas)} de la sede.`}
		>
			{open && <OpenCycleForm {...{ siteId, context, areas, onClose, onDone }} />}
		</Dialog>
	);
}

function OpenCycleForm({
	siteId,
	context,
	areas,
	onClose,
	onDone,
}: {
	siteId: string;
	context: CycleContext;
	areas: number;
	onClose: () => void;
	onDone: (r: { areas: number; carriedOver: number }) => void;
}) {
	const last = context.cycles[0] ?? null;
	const [startsOn, setStartsOn] = useState(() => proposedStart(last, context.today));
	/** Mientras no se escriba un cierre, sigue al inicio. */
	const [ownEnd, setOwnEnd] = useState<string | null>(null);
	const [key] = useState(uuidv7);
	const endsOn = ownEnd ?? (startsOn ? cycleEnd(startsOn, context.days) : "");
	const valid = startsOn !== "" && endsOn >= startsOn;
	const working = valid
		? workingDaysBetween(startsOn, endsOn, new Set(context.holidays)).length
		: 0;
	const perDay = working > 0 ? Math.ceil(areas / working) : null;
	const save = useMutation({
		mutationFn: () =>
			api<{ id: string; areas: number; carriedOver: number }>("/cycles", {
				method: "POST",
				body: { siteId, startsOn, endsOn },
				headers: { "idempotency-key": key },
			}),
		onSuccess: async (r) => {
			await refresh();
			onDone(r);
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	const leftover = last?.pending ?? 0;
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field
					label="Empieza"
					type="date"
					size="field"
					value={startsOn}
					onChange={(e) => setStartsOn(e.target.value)}
					error={problem?.fieldError("startsOn")}
				/>
				<Field
					label="Cierra"
					type="date"
					size="field"
					min={startsOn}
					value={endsOn}
					onChange={(e) => setOwnEnd(e.target.value)}
					error={
						endsOn && startsOn && endsOn < startsOn
							? "El cierre debe ser posterior al inicio."
							: problem?.fieldError("endsOn")
					}
				/>
			</div>
			{valid && (
				<p className="text-sm" aria-live="polite">
					Son {formatInteger(cycleLength({ startsOn, endsOn }))} días, {formatInteger(working)}{" "}
					hábiles.{" "}
					{perDay !== null &&
						(perDay <= context.goal
							? `Con ${formatInteger(perDay)} al día se terminan todas las áreas; la meta es ${formatInteger(context.goal)}.`
							: `Harían falta ${formatInteger(perDay)} al día, más que la meta de ${formatInteger(context.goal)}.`)}
				</p>
			)}
			{leftover > 0 && (
				<Message
					tone="caution"
					title={`${areaCount(leftover)} del ciclo anterior ${leftover === 1 ? "quedó" : "quedaron"} sin realizar`}
				>
					Pasan a este ciclo, van primero en la lista y cuentan como no cumplidas en el anterior.
				</Message>
			)}
			{save.error && !problem?.problem.errors && (
				<Message tone="fail" title={problem?.problem.title ?? "No se pudo abrir el ciclo"}>
					{problem?.problem.detail ?? "Revisa la conexión e intenta de nuevo."}
				</Message>
			)}
			<div className="controls flex flex-wrap gap-2">
				<Button type="submit" size="field" disabled={!valid || save.isPending}>
					{save.isPending ? "Abriendo…" : "Abrir ciclo"}
				</Button>
				<Button variant="quiet" size="field" onClick={onClose}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}

function CloseDateDialog({
	open,
	cycle,
	today,
	onClose,
	onDone,
}: {
	open: boolean;
	cycle: { id: string; startsOn: string; endsOn: string };
	today: string;
	onClose: () => void;
	onDone: (endsOn: string) => void;
}) {
	const [endsOn, setEndsOn] = useState(cycle.endsOn);
	const save = useMutation({
		mutationFn: () => api(`/cycles/${cycle.id}`, { method: "PATCH", body: { endsOn } }),
		onSuccess: async () => {
			await refresh();
			onDone(endsOn);
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title="Cambiar fecha de cierre"
			description={`El ciclo empezó el ${formatIsoDay(cycle.startsOn)}.`}
		>
			<form
				className="flex flex-col gap-5"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
			>
				<Field
					label="Cierra"
					type="date"
					size="field"
					min={addDays(today, -1)}
					value={endsOn}
					onChange={(e) => setEndsOn(e.target.value)}
					error={problem?.fieldError("endsOn")}
					hint="Si cierras antes, lo que falte queda vencido y ya puedes abrir el ciclo siguiente."
				/>
				{save.error && !problem?.problem.errors && (
					<Message tone="fail" title={problem?.problem.title ?? "No se cambió la fecha"}>
						{problem?.problem.detail ?? "Intenta de nuevo."}
					</Message>
				)}
				<div className="controls flex flex-wrap gap-2">
					<Button type="submit" size="field" disabled={!endsOn || save.isPending}>
						Guardar fecha
					</Button>
					<Button variant="quiet" size="field" onClick={onClose}>
						Cancelar
					</Button>
				</div>
			</form>
		</Dialog>
	);
}

function CancelCycleDialog({
	open,
	cycle,
	onClose,
	onDone,
}: {
	open: boolean;
	cycle: CycleItem;
	onClose: () => void;
	onDone: (kept: number) => void;
}) {
	return (
		<Dialog
			open={open}
			onClose={onClose}
			title="Anular ciclo"
			description={`Ciclo del ${cycleRange(cycle)}.`}
		>
			{open && <CancelCycleForm {...{ cycle, onClose, onDone }} />}
		</Dialog>
	);
}

function CancelCycleForm({
	cycle,
	onClose,
	onDone,
}: {
	cycle: CycleItem;
	onClose: () => void;
	onDone: (kept: number) => void;
}) {
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: () => cancelCycle(cycle.batchId, reason),
		onSuccess: async () => {
			void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
			await refresh();
			onDone(cycle.done);
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
				<li>{areaCount(cycle.pending)} sin realizar salen de Seguimiento.</li>
				{cycle.done > 0 && (
					<li>
						{areaCount(cycle.done)} ya{" "}
						{cycle.done === 1 ? "realizada conserva" : "realizadas conservan"} su ronda, sus firmas
						y su informe.
					</li>
				)}
				<li>
					Al abrir otro ciclo entran de nuevo todas las áreas
					{cycle.done > 0 && ", también las ya realizadas"}.
				</li>
			</ul>
			<Field
				label="Motivo"
				size="field"
				value={reason}
				onChange={(e) => setReason(e.target.value)}
				error={problem?.fieldError("reason")}
				hint="Queda en el historial y en la bitácora. Un ciclo anulado no se puede recuperar."
			/>
			{save.error && !problem?.problem.errors && (
				<Message tone="fail" title={problem?.problem.title ?? "No se pudo anular el ciclo"}>
					{problem?.problem.detail ?? "Revisa la conexión e intenta de nuevo."}
				</Message>
			)}
			<div className="controls flex flex-wrap gap-2">
				<Button type="submit" size="field" variant="danger" disabled={save.isPending}>
					{save.isPending ? "Anulando…" : "Anular ciclo"}
				</Button>
				<Button variant="quiet" size="field" onClick={onClose}>
					Volver
				</Button>
			</div>
		</form>
	);
}

function RemoveDialog({
	entry,
	onClose,
	onDone,
}: {
	entry: AreaEntry | null;
	onClose: () => void;
	onDone: (code: string) => void;
}) {
	return (
		<Dialog
			open={entry !== null}
			onClose={onClose}
			title={entry ? `Quitar ${entry.area.code} del ciclo` : ""}
			description={entry ? `${entry.area.name} · ${entry.area.unitName}` : undefined}
		>
			{entry && <RemoveForm key={entry.area.id} entry={entry} onClose={onClose} onDone={onDone} />}
		</Dialog>
	);
}

function RemoveForm({
	entry,
	onClose,
	onDone,
}: {
	entry: AreaEntry;
	onClose: () => void;
	onDone: (code: string) => void;
}) {
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: () =>
			api(`/work-orders/${entry.order?.id}/cancel`, { method: "POST", body: { reason } }),
		onSuccess: async () => {
			await refresh();
			onDone(entry.area.code);
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<Field
				label="Motivo"
				size="field"
				value={reason}
				onChange={(e) => setReason(e.target.value)}
				error={problem?.fieldError("reason")}
				hint="Queda en la bitácora. Vuelve a entrar en el ciclo siguiente."
			/>
			{save.error && !problem?.problem.errors && (
				<Message tone="fail" title={problem?.problem.title ?? "No se pudo quitar"}>
					{problem?.problem.detail ?? "Intenta de nuevo."}
				</Message>
			)}
			<div className="controls flex flex-wrap gap-2">
				<Button type="submit" size="field" variant="danger" disabled={save.isPending}>
					Quitar del ciclo
				</Button>
				<Button variant="quiet" size="field" onClick={onClose}>
					Volver
				</Button>
			</div>
		</form>
	);
}
