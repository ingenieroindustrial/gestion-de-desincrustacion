import {
	type Announcements,
	type CollisionDetection,
	DndContext,
	type DragEndEvent,
	KeyboardSensor,
	PointerSensor,
	pointerWithin,
	rectIntersection,
	type ScreenReaderInstructions,
	useDraggable,
	useDroppable,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import {
	ArrowCounterClockwiseIcon,
	CaretLeftIcon,
	CaretRightIcon,
	DotsSixVerticalIcon,
	LockSimpleIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { formatInteger, formatIsoDay } from "../../../../shared/format.ts";
import { canMove } from "../../../../shared/scheduling/calendar.ts";
import { bogotaHhmm } from "../../../../shared/schemas/work-orders.ts";
import { WORK_ORDER_STATUS_LABELS } from "../../../../shared/work-order/states.ts";
import { ApiProblem } from "../../../lib/api.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { Dialog } from "../../../ui/Dialog.tsx";
import { Field } from "../../../ui/Field.tsx";
import { Message } from "../../../ui/Message.tsx";
import { OrderStateBadge } from "../../../ui/OrderStateBadge.tsx";
import { Select } from "../../../ui/Select.tsx";
import type { Site } from "../../catalog/api.ts";
import { useAssignees } from "../api.ts";
import {
	type CalendarCrew,
	type CalendarOrder,
	type MoveTarget,
	moveOrder,
	targetOf,
} from "./api.ts";

/** Fecha de hoy en Bogotá (UTC−5, sin horario de verano). */
export const todayInBogota = () => new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);

export const timeRange = (o: CalendarOrder) =>
	`${bogotaHhmm(o.windowStart)}–${bogotaHhmm(o.windowEnd)}`;

export const problemText = (e: unknown) =>
	e instanceof ApiProblem
		? (e.problem.detail ?? e.problem.title)
		: "No se pudo guardar. Revise la conexión e intente de nuevo.";

/** Instrucciones y anuncios en español para arrastrar con teclado o lector de pantalla. */
const INSTRUCTIONS: ScreenReaderInstructions = {
	draggable:
		"Para mover la orden, pulse Espacio o Enter, use las flechas y pulse Espacio o Enter para soltar. Escape cancela.",
};

function announcements(describe: (id: string | number | undefined) => string): Announcements {
	return {
		onDragStart: ({ active }) => `Tomó la orden ${String(active.data.current?.code ?? "")}.`,
		onDragOver: ({ active, over }) =>
			over
				? `${String(active.data.current?.code ?? "")} está sobre ${describe(over.id)}.`
				: "Fuera de un destino.",
		onDragEnd: ({ active, over }) =>
			over
				? `Soltó ${String(active.data.current?.code ?? "")} en ${describe(over.id)}.`
				: "Se canceló el movimiento.",
		onDragCancel: () => "Se canceló el movimiento.",
	};
}

/** Con puntero gana el destino bajo el cursor; con teclado, el que más se cruza. */
const collision: CollisionDetection = (args) => {
	if (args.pointerCoordinates) {
		const hits = pointerWithin(args);
		if (hits.length > 0) return hits;
	}
	return rectIntersection(args);
};

/** Contexto de arrastre con sensores de puntero y teclado. */
export function DragArea({
	children,
	onDragEnd,
	describe,
}: {
	children: ReactNode;
	onDragEnd: (event: DragEndEvent) => void;
	describe: (id: string | number | undefined) => string;
}) {
	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
		useSensor(KeyboardSensor),
	);
	return (
		<DndContext
			sensors={sensors}
			collisionDetection={collision}
			autoScroll={{ threshold: { x: 0, y: 0.08 }, acceleration: 4 }}
			onDragEnd={onDragEnd}
			accessibility={{
				announcements: announcements(describe),
				screenReaderInstructions: INSTRUCTIONS,
			}}
		>
			{children}
		</DndContext>
	);
}

/** Destino donde se suelta una orden (un día, una hora o una cuadrilla). */
export function DropZone({
	id,
	data,
	className,
	children,
	as: Tag = "div",
}: {
	id: string;
	data: Record<string, unknown>;
	className?: string | undefined;
	children: ReactNode;
	as?: "div" | "td" | "li";
}) {
	const { setNodeRef, isOver } = useDroppable({ id, data });
	return (
		<Tag
			ref={setNodeRef as (el: HTMLElement | null) => void}
			className={cx(
				className,
				isOver && "bg-highlight/60 outline-2 -outline-offset-2 outline-brand",
			)}
		>
			{children}
		</Tag>
	);
}

/**
 * Orden en el calendario. El asa arrastra (con puntero o con teclado) y el cuerpo abre
 * «Mover a…». El estado va en texto e icono, nunca solo en color (§5.6).
 */
export function OrderChip({
	order,
	canWrite,
	onOpen,
	compact = false,
	showCrew = true,
	late = false,
	bar = false,
	style,
	className,
}: {
	order: CalendarOrder;
	canWrite: boolean;
	onOpen: (order: CalendarOrder) => void;
	compact?: boolean;
	showCrew?: boolean;
	/** La ejecución estimada termina después de la ventana (línea de tiempo). */
	late?: boolean;
	/** Barra de la línea de tiempo: sin hora visible (la da su posición). */
	bar?: boolean;
	style?: React.CSSProperties | undefined;
	className?: string | undefined;
}) {
	const movable = canWrite && canMove(order.status);
	const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
		id: order.id,
		data: { code: order.code, order },
		disabled: !movable,
	});
	const started = !canMove(order.status);
	return (
		<div
			ref={setNodeRef}
			style={{ ...style, transform: CSS.Translate.toString(transform) }}
			className={cx(
				"group flex min-w-0 items-stretch overflow-hidden rounded-xs border bg-paper-raised text-left shadow-(--shadow-control)",
				order.priority === 1 ? "border-l-4 border-l-fail" : "border-l-4 border-l-brand",
				"border-rule",
				started && "border-l-graphite bg-paper-sunk shadow-none",
				late && "border-caution border-dashed",
				isDragging && "z-20 shadow-(--shadow-raised) ring-2 ring-brand",
				isDragging && !bar && "relative",
				className,
			)}
		>
			{bar ? null : movable ? (
				<button
					type="button"
					aria-label={`Arrastrar ${order.code}`}
					className="flex w-6 shrink-0 cursor-grab touch-none items-center justify-center text-graphite hover:bg-paper-sunk hover:text-ink active:cursor-grabbing"
					{...attributes}
					{...listeners}
				>
					<DotsSixVerticalIcon aria-hidden="true" size={14} weight="bold" />
				</button>
			) : (
				<span className="flex w-6 shrink-0 items-center justify-center text-graphite">
					<LockSimpleIcon aria-hidden="true" size={12} />
				</span>
			)}
			<button
				type="button"
				onClick={() => onOpen(order)}
				title={bar || compact ? `${order.code} · ${order.assetName}` : undefined}
				/* En la barra se arrastra con el puntero; con teclado, Enter abre «Mover a…». */
				onPointerDown={
					bar && movable
						? (listeners?.onPointerDown as React.PointerEventHandler<HTMLButtonElement> | undefined)
						: undefined
				}
				className={cx(
					"flex min-w-0 flex-1 flex-col px-1.5 py-1 text-left hover:bg-paper-sunk",
					bar && movable && "cursor-grab touch-none active:cursor-grabbing",
				)}
			>
				<span className={cx("flex min-w-0 items-baseline gap-1.5 text-xs", bar && "sr-only")}>
					{!bar && (
						<span className="font-mono tabular-nums text-graphite">
							{bogotaHhmm(order.windowStart)}
						</span>
					)}
					{/* En el mes la celda es angosta: el código del activo se distingue, el nombre no. */}
					<span className="truncate font-semibold">
						{compact ? order.assetCode : order.assetName}
					</span>
				</span>
				{!compact && (
					<span className="truncate text-xs text-graphite">
						{order.code}
						{showCrew && ` · ${order.crewName ?? "Sin cuadrilla"}`}
					</span>
				)}
				<span className="sr-only">
					{order.code}, {timeRange(order)}, {order.unitName},{" "}
					{WORK_ORDER_STATUS_LABELS[order.status]}
					{order.priority === 1 ? ", prioridad alta" : ""}
					{late ? ", terminaría fuera de su ventana" : ""}
				</span>
			</button>
		</div>
	);
}

/** Barra de período: anterior, hoy, siguiente y el rótulo del rango. */
export function PeriodNav({
	label,
	onPrev,
	onNext,
	onToday,
	prevLabel,
	nextLabel,
}: {
	label: string;
	onPrev: () => void;
	onNext: () => void;
	onToday: () => void;
	prevLabel: string;
	nextLabel: string;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<div className="flex items-center">
				<Button variant="secondary" onClick={onPrev} className="rounded-r-none px-2.5">
					<CaretLeftIcon aria-hidden="true" size={16} />
					<span className="sr-only">{prevLabel}</span>
				</Button>
				<Button variant="secondary" onClick={onToday} className="-ml-px rounded-none">
					Hoy
				</Button>
				<Button variant="secondary" onClick={onNext} className="-ml-px rounded-l-none px-2.5">
					<CaretRightIcon aria-hidden="true" size={16} />
					<span className="sr-only">{nextLabel}</span>
				</Button>
			</div>
			<h2 aria-live="polite" className="text-lg font-semibold tabular-nums first-letter:uppercase">
				{label}
			</h2>
		</div>
	);
}

export function SiteSelect({
	sites,
	value,
	onChange,
}: {
	sites: Site[];
	value: string;
	onChange: (id: string) => void;
}) {
	return (
		<Select
			label="Sede"
			className="w-full sm:w-56"
			value={value}
			onChange={(e) => onChange(e.target.value)}
			options={sites.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))}
		/>
	);
}

export interface MoveNotice {
	tone: "ok" | "fail";
	text: string;
	undo?: { order: CalendarOrder; target: MoveTarget } | undefined;
}

/**
 * Mueve una orden y prepara el aviso con «Deshacer» (el movimiento inverso). Lo usan el
 * arrastre, «Mover a…» y la línea de tiempo.
 */
export function useMover(onNotice: (n: MoveNotice | null) => void) {
	const assignees = useAssignees();
	return useMutation({
		mutationFn: async ({
			order,
			target,
			undoing = false,
		}: {
			order: CalendarOrder;
			target: MoveTarget;
			undoing?: boolean;
		}) => ({
			changed: await moveOrder(order, target, assignees.data),
			order,
			target,
			undoing,
		}),
		onMutate: () => onNotice(null),
		onSuccess: ({ changed, order, target, undoing }) => {
			if (!changed) return;
			const where = [
				formatIsoDay(target.date),
				`${target.start}–${target.end}`,
				target.crewId !== order.crewId ? "con otra cuadrilla" : null,
			]
				.filter(Boolean)
				.join(", ");
			onNotice({
				tone: "ok",
				text: undoing
					? `Se devolvió ${order.code} a ${where}.`
					: `${order.code} quedó el ${where}.`,
				undo: undoing
					? undefined
					: {
							order: {
								...order,
								scheduledDate: target.date,
								windowStart: `${target.date}T00:00:00Z`,
								windowEnd: `${target.date}T00:00:00Z`,
								crewId: target.crewId,
							},
							target: targetOf(order),
						},
			});
		},
		onError: (e, { order }) => onNotice({ tone: "fail", text: `${order.code}: ${problemText(e)}` }),
	});
}

/** Aviso en línea del último movimiento, con la opción de deshacerlo. */
export function MoveMessage({
	notice,
	onUndo,
	busy,
}: {
	notice: MoveNotice | null;
	onUndo: (undo: NonNullable<MoveNotice["undo"]>) => void;
	busy: boolean;
}) {
	if (busy) return <Message title="Moviendo la orden…" />;
	if (!notice) return null;
	return (
		<Message
			tone={notice.tone}
			title={notice.tone === "ok" ? "Se movió la orden" : "No se pudo mover la orden"}
			action={
				notice.undo && (
					<Button
						variant="secondary"
						icon={<ArrowCounterClockwiseIcon size={16} />}
						onClick={() => notice.undo && onUndo(notice.undo)}
					>
						Deshacer
					</Button>
				)
			}
		>
			{notice.text}
		</Message>
	);
}

/**
 * «Mover a…»: la alternativa al arrastre para teclado y pantallas táctiles. Cambia la
 * fecha, la ventana y la cuadrilla en un solo paso.
 */
export function MoveDialog({
	order,
	crews,
	canWrite,
	onClose,
	onMove,
	pending,
	error,
}: {
	order: CalendarOrder | null;
	crews: CalendarCrew[];
	canWrite: boolean;
	onClose: () => void;
	onMove: (order: CalendarOrder, target: MoveTarget) => void;
	pending: boolean;
	error: string | null;
}) {
	const movable = order !== null && canWrite && canMove(order.status);
	return (
		<Dialog
			open={order !== null}
			onClose={onClose}
			title={order ? (movable ? `Mover ${order.code}` : `Orden ${order.code}`) : ""}
			description={
				order ? `${order.assetCode} · ${order.assetName} · ${order.unitName}` : undefined
			}
		>
			{order && (
				<MoveForm
					key={order.id}
					order={order}
					crews={crews}
					movable={movable}
					onMove={onMove}
					pending={pending}
					error={error}
				/>
			)}
		</Dialog>
	);
}

function MoveForm({
	order,
	crews,
	movable,
	onMove,
	pending,
	error,
}: {
	order: CalendarOrder;
	crews: CalendarCrew[];
	movable: boolean;
	onMove: (order: CalendarOrder, target: MoveTarget) => void;
	pending: boolean;
	error: string | null;
}) {
	const initial = targetOf(order);
	const [target, setTarget] = useState<MoveTarget>(initial);
	const [local, setLocal] = useState<string | null>(null);
	const set = (patch: Partial<MoveTarget>) => setTarget((t) => ({ ...t, ...patch }));
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (target.end <= target.start) {
			setLocal("La hora de fin debe ser posterior a la de inicio.");
			return;
		}
		setLocal(null);
		onMove(order, target);
	};
	return (
		<div className="flex flex-col gap-6">
			<dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
				<div className="col-span-2">
					<dt className="sr-only">Estado</dt>
					<dd>
						<OrderStateBadge status={order.status} />
					</dd>
				</div>
				<div>
					<dt className="text-graphite">Programada</dt>
					<dd className="tabular-nums">
						{formatIsoDay(order.scheduledDate)}, {timeRange(order)}
					</dd>
				</div>
				<div>
					<dt className="text-graphite">Cuadrilla</dt>
					<dd>{order.crewName ?? "Sin cuadrilla"}</dd>
				</div>
				<div>
					<dt className="text-graphite">Tiempo estándar</dt>
					<dd className="tabular-nums">{formatInteger(order.minutes)} min</dd>
				</div>
				<div>
					<dt className="text-graphite">Operario</dt>
					<dd>{order.assigneeName ?? "Sin operario"}</dd>
				</div>
			</dl>
			{movable ? (
				<form onSubmit={submit} className="flex flex-col gap-4" noValidate>
					<Field
						label="Fecha"
						type="date"
						required
						value={target.date}
						onChange={(e) => set({ date: e.target.value })}
					/>
					<div className="grid grid-cols-2 gap-3">
						<Field
							label="Inicio"
							type="time"
							step={900}
							required
							value={target.start}
							onChange={(e) => set({ start: e.target.value })}
						/>
						<Field
							label="Fin"
							type="time"
							step={900}
							required
							value={target.end}
							onChange={(e) => set({ end: e.target.value })}
							error={local ?? undefined}
						/>
					</div>
					<Select
						label="Cuadrilla"
						value={target.crewId ?? ""}
						onChange={(e) => set({ crewId: e.target.value || order.crewId })}
						{...(order.crewId ? {} : { placeholder: "Sin cuadrilla" })}
						options={crews.map((c) => ({ value: c.id, label: c.name }))}
						hint="Si el operario no es de la nueva cuadrilla, la orden queda sin operario."
					/>
					{error && (
						<Message tone="fail" title="No se pudo mover la orden">
							{error}
						</Message>
					)}
					<div>
						<Button type="submit" disabled={pending}>
							{pending ? "Moviendo…" : "Mover la orden"}
						</Button>
					</div>
				</form>
			) : (
				<Message title="Esta orden no se puede mover">
					Solo se mueven órdenes programadas o asignadas, y solo lo hacen la coordinación o la
					administración.
				</Message>
			)}
		</div>
	);
}
