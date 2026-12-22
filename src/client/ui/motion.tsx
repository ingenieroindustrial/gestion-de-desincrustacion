import { type CSSProperties, useEffect, useState } from "react";
import { formatInteger } from "../../shared/format.ts";
import { cx } from "./cx.ts";

/** Índice de entrada escalonada para la clase `rise`. */
export const step = (i: number) => ({ "--i": i }) as CSSProperties;

const reduced = () =>
	typeof matchMedia === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Cifra que sube hasta su valor. El lector de pantalla recibe siempre el valor final. */
export function CountUp({
	value,
	format = formatInteger,
	className,
}: {
	value: number;
	format?: (n: number) => string;
	className?: string;
}) {
	const [shown, setShown] = useState(() => (reduced() ? value : 0));
	useEffect(() => {
		if (reduced()) {
			setShown(value);
			return;
		}
		let frame = 0;
		let from: number | null = null;
		const start = performance.now();
		const tick = (now: number) => {
			const t = Math.min(1, (now - start) / 600);
			setShown((current) => {
				from ??= current;
				return from + (value - from) * (1 - (1 - t) ** 3);
			});
			if (t < 1) frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [value]);
	return (
		<data value={value} className={cx("tabular", className)}>
			<span aria-hidden="true">{format(shown)}</span>
			<span className="sr-only">{format(value)}</span>
		</data>
	);
}

/** Anillo de avance: se dibuja al entrar. El texto del centro lo pone quien lo usa. */
export function ProgressRing({
	value,
	size = 120,
	stroke = 10,
	children,
	label,
}: {
	/** De 0 a 1. */
	value: number;
	size?: number;
	stroke?: number;
	children?: React.ReactNode;
	label: string;
}) {
	const r = (size - stroke) / 2;
	const length = 2 * Math.PI * r;
	const p = Math.max(0, Math.min(1, value));
	return (
		<div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
			<svg width={size} height={size} role="img" aria-label={label} className="-rotate-90">
				<circle
					cx={size / 2}
					cy={size / 2}
					r={r}
					fill="none"
					strokeWidth={stroke}
					className="stroke-paper-sunk"
				/>
				{p > 0 && (
					<circle
						cx={size / 2}
						cy={size / 2}
						r={r}
						fill="none"
						strokeWidth={stroke}
						strokeLinecap="round"
						strokeDasharray={length}
						strokeDashoffset={length * (1 - p)}
						style={
							{
								"--length": length,
								animation: "draw 900ms var(--ease-settle) backwards",
								transition: "stroke-dashoffset 600ms var(--ease-settle)",
							} as CSSProperties
						}
						className="stroke-brand"
					/>
				)}
			</svg>
			<div className="absolute inset-0 grid place-items-center text-center">{children}</div>
		</div>
	);
}

/** Chulo que se traza al confirmar. */
export function DrawnCheck({ size = 20 }: { size?: number }) {
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="pop">
			<path
				d="M5 12.5l4.5 4.5L19 7.5"
				fill="none"
				stroke="currentColor"
				strokeWidth="3"
				strokeLinecap="round"
				strokeLinejoin="round"
				className="draw"
				style={{ "--length": 24 } as CSSProperties}
			/>
		</svg>
	);
}

/** Filas de carga con la forma de una lista. */
export function SkeletonList({ rows = 5, label }: { rows?: number; label: string }) {
	return (
		<div className="flex flex-col gap-3" role="status">
			<span className="sr-only">{label}</span>
			{Array.from({ length: rows }, (_, i) => (
				<div key={i} className="skeleton h-18" aria-hidden="true" />
			))}
		</div>
	);
}
