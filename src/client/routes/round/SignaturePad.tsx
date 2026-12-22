import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button } from "../../ui/Button.tsx";

/**
 * Firma manuscrita (§4.6): lienzo con Pointer Events, trazo suavizado con curvas
 * cuadráticas por puntos medios y grosor según la presión del lápiz cuando existe.
 * Exporta la firma en SVG (vectorial, para el acta) y PNG (respaldo).
 */

interface Point {
	x: number;
	y: number;
	w: number;
}
type Stroke = Point[];

export interface SignatureExport {
	svg: string;
	pngBase64: string;
}

export interface SignaturePadHandle {
	export(): SignatureExport | null;
	clear(): void;
}

const INK = "#0F2340";
const BASE_WIDTH = 2.6;
/** Una firma real tiene algo de recorrido; un toque suelto no cuenta. */
const MIN_INK_LENGTH = 40;
const PNG_MAX_WIDTH = 900;

const widthFor = (e: PointerEvent) =>
	e.pointerType === "pen" && e.pressure > 0 ? BASE_WIDTH * (0.45 + e.pressure * 1.1) : BASE_WIDTH;

function strokeLength(stroke: Stroke) {
	let total = 0;
	for (let i = 1; i < stroke.length; i++) {
		const a = stroke[i - 1] as Point;
		const b = stroke[i] as Point;
		total += Math.hypot(b.x - a.x, b.y - a.y);
	}
	return total;
}

/** Trazado SVG suavizado: curvas por los puntos medios entre muestras. */
export function strokePath(stroke: Stroke): string {
	const r = (n: number) => Math.round(n * 10) / 10;
	const [first] = stroke;
	if (!first) return "";
	if (stroke.length < 3)
		return stroke.map((p, i) => `${i === 0 ? "M" : "L"}${r(p.x)} ${r(p.y)}`).join("");
	let d = `M${r(first.x)} ${r(first.y)}`;
	for (let i = 1; i < stroke.length - 1; i++) {
		const p = stroke[i] as Point;
		const n = stroke[i + 1] as Point;
		d += `Q${r(p.x)} ${r(p.y)} ${r((p.x + n.x) / 2)} ${r((p.y + n.y) / 2)}`;
	}
	const last = stroke[stroke.length - 1] as Point;
	return `${d}L${r(last.x)} ${r(last.y)}`;
}

export function signatureSvg(strokes: Stroke[], width: number, height: number): string {
	const paths = strokes
		.filter((s) => s.length > 0)
		.map((s) => {
			const w = s.reduce((sum, p) => sum + p.w, 0) / s.length;
			return `<path d="${strokePath(s)}" stroke-width="${Math.round(w * 10) / 10}"/>`;
		})
		.join("");
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(width)} ${Math.round(height)}" fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, scale = 1) {
	ctx.strokeStyle = INK;
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	for (let i = 1; i < stroke.length; i++) {
		const a = stroke[i - 1] as Point;
		const b = stroke[i] as Point;
		const prev = stroke[i - 2];
		ctx.lineWidth = ((a.w + b.w) / 2) * scale;
		ctx.beginPath();
		const startX = prev ? (prev.x + a.x) / 2 : a.x;
		const startY = prev ? (prev.y + a.y) / 2 : a.y;
		ctx.moveTo(startX * scale, startY * scale);
		ctx.quadraticCurveTo(
			a.x * scale,
			a.y * scale,
			((a.x + b.x) / 2) * scale,
			((a.y + b.y) / 2) * scale,
		);
		ctx.stroke();
	}
}

export function SignaturePad({
	ref,
	label,
	onInkChange,
}: {
	ref?: Ref<SignaturePadHandle>;
	label: string;
	onInkChange: (hasInk: boolean) => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const strokes = useRef<Stroke[]>([]);
	const active = useRef<number | null>(null);
	const [hasInk, setHasInk] = useState(false);

	const size = useCallback(() => {
		const el = canvas.current;
		return el ? { width: el.clientWidth, height: el.clientHeight } : { width: 0, height: 0 };
	}, []);

	const redraw = useCallback(() => {
		const el = canvas.current;
		const ctx = el?.getContext("2d");
		if (!el || !ctx) return;
		const ratio = window.devicePixelRatio || 1;
		const { width, height } = size();
		el.width = Math.round(width * ratio);
		el.height = Math.round(height * ratio);
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		ctx.clearRect(0, 0, width, height);
		for (const s of strokes.current) drawStroke(ctx, s);
	}, [size]);

	useEffect(() => {
		redraw();
		const observer = new ResizeObserver(() => redraw());
		if (canvas.current) observer.observe(canvas.current);
		return () => observer.disconnect();
	}, [redraw]);

	const updateInk = useCallback(() => {
		const ink = strokes.current.reduce((sum, s) => sum + strokeLength(s), 0) >= MIN_INK_LENGTH;
		setHasInk(ink);
		onInkChange(ink);
	}, [onInkChange]);

	const clear = useCallback(() => {
		strokes.current = [];
		redraw();
		updateInk();
	}, [redraw, updateInk]);

	useImperativeHandle(
		ref,
		() => ({
			clear,
			export() {
				if (!hasInk) return null;
				const { width, height } = size();
				const svg = signatureSvg(strokes.current, width, height);
				const scale = Math.min(1, PNG_MAX_WIDTH / Math.max(width, 1));
				const out = document.createElement("canvas");
				out.width = Math.round(width * scale);
				out.height = Math.round(height * scale);
				const ctx = out.getContext("2d");
				if (!ctx) return null;
				ctx.fillStyle = "#ffffff";
				ctx.fillRect(0, 0, out.width, out.height);
				for (const s of strokes.current) drawStroke(ctx, s, scale);
				const pngBase64 = out.toDataURL("image/png").split(",")[1] ?? "";
				return { svg, pngBase64 };
			},
		}),
		[clear, hasInk, size],
	);

	const point = (e: PointerEvent): Point => {
		const rect = (canvas.current as HTMLCanvasElement).getBoundingClientRect();
		return { x: e.clientX - rect.left, y: e.clientY - rect.top, w: widthFor(e) };
	};

	return (
		<div className="flex flex-col gap-3">
			<div className="relative rounded-md border border-ink bg-paper-raised">
				<canvas
					ref={canvas}
					role="img"
					aria-label={hasInk ? `${label}: firma registrada` : `${label}: vacío`}
					className="block h-56 w-full cursor-crosshair touch-none select-none sm:h-72"
					onPointerDown={(e) => {
						if (active.current !== null) return;
						e.currentTarget.setPointerCapture(e.pointerId);
						active.current = e.pointerId;
						strokes.current.push([point(e.nativeEvent)]);
						redraw();
					}}
					onPointerMove={(e) => {
						if (active.current !== e.pointerId) return;
						const stroke = strokes.current[strokes.current.length - 1];
						if (!stroke) return;
						const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
						for (const ev of events.length ? events : [e.nativeEvent]) stroke.push(point(ev));
						const ctx = canvas.current?.getContext("2d");
						if (ctx) drawStroke(ctx, stroke.slice(-events.length - 2));
					}}
					onPointerUp={(e) => {
						if (active.current !== e.pointerId) return;
						active.current = null;
						updateInk();
					}}
					onPointerCancel={() => {
						active.current = null;
						updateInk();
					}}
				/>
				{/* Línea de firma: guía visual, no parte de la firma. */}
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-6 bottom-12 border-b border-dashed border-rule"
				/>
				{!hasInk && (
					<p
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-6 bottom-4 text-sm text-graphite"
					>
						Firma sobre la línea con el dedo o el lápiz
					</p>
				)}
			</div>
			<Button
				variant="secondary"
				size="field"
				icon={<ArrowCounterClockwiseIcon size={22} />}
				onClick={clear}
				disabled={!hasInk && strokes.current.length === 0}
			>
				Limpiar firma
			</Button>
		</div>
	);
}
