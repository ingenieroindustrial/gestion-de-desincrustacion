import { useId, useLayoutEffect, useRef, useState } from "react";
import { cx } from "./cx.ts";

type Tone = "pending" | "fail" | "ok";
const FILL: Record<Tone, string> = { pending: "bg-pending", fail: "bg-fail-strong", ok: "bg-ok" };

/**
 * Selector de opciones excluyentes (radio nativo, navegable con flechas). La marca de
 * selección se desliza entre opciones. Con `size="field"` cada opción mide 56 px.
 */
export function Segmented<T extends string>({
	legend,
	options,
	value,
	onChange,
	size = "desk",
	hideLegend = false,
	error,
	"data-field": field,
}: {
	legend: string;
	/**
	 * `tone` colorea la opción cuando está elegida; el texto sigue diciendo el estado.
	 * `hint` aclara la opción en una segunda línea pequeña.
	 * `count` va junto al texto y, en teléfono, debajo para que quepan tres opciones.
	 */
	options: ReadonlyArray<{ value: T; label: string; count?: string; hint?: string; tone?: Tone }>;
	value: T | null;
	onChange: (value: T) => void;
	size?: "field" | "desk";
	hideLegend?: boolean;
	error?: string | undefined;
	/** Ruta del campo, para llegar a él desde una lista de pendientes. */
	"data-field"?: string;
}) {
	const name = useId();
	const tone = options.find((o) => o.value === value)?.tone;
	const fill = tone ? FILL[tone] : "bg-ink";
	const track = useRef<HTMLDivElement>(null);
	const [thumb, setThumb] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
	useLayoutEffect(() => {
		const el = track.current;
		if (!el) return;
		const place = () => {
			const on = el.querySelector<HTMLElement>("[data-on]");
			setThumb(
				on ? { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight } : null,
			);
		};
		place();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(place);
		observer.observe(el);
		return () => observer.disconnect();
	}, [value, options.length]);

	return (
		<fieldset
			data-field={field}
			aria-describedby={error ? `${name}-error` : undefined}
			className="flex min-w-0 flex-col gap-1.5"
		>
			<legend
				className={
					hideLegend
						? "sr-only"
						: cx("mb-1.5 font-semibold", size === "field" ? "text-base" : "text-sm")
				}
			>
				{legend}
			</legend>
			{/* En pantallas angostas las opciones pasan a otra línea en lugar de desbordar. */}
			<div
				ref={track}
				className={cx(
					"relative flex flex-wrap rounded-md border bg-paper-sunk/80 p-1 shadow-[inset_0_1px_3px_rgb(15_35_64/0.12)]",
					error ? "border-2 border-fail" : "border-control/80",
				)}
			>
				{thumb && (
					<span
						aria-hidden="true"
						className={cx(
							"absolute top-0 left-0 rounded-sm shadow-(--shadow-control) transition-[transform,width,background-color] duration-(--duration-settle) ease-(--ease-settle)",
							fill,
						)}
						style={{
							transform: `translate(${thumb.x}px, ${thumb.y}px)`,
							width: thumb.w,
							height: thumb.h,
						}}
					/>
				)}
				{options.map((option) => (
					<label
						key={option.value}
						data-on={option.value === value ? "" : undefined}
						className={cx(
							"relative flex flex-1 cursor-pointer items-center justify-center rounded-sm px-2 text-center font-semibold sm:px-3 whitespace-nowrap transition-colors duration-(--duration-base)",
							"has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
							// Cuatro opciones en el teléfono: dos y dos, en lugar de tres y una.
							options.length === 4 && size === "field" && "max-sm:basis-1/2",
							size === "field" ? "min-h-13 text-base" : "min-h-10 text-sm lg:min-h-8",
							option.value === value
								? thumb
									? "text-paper"
									: cx(fill, "text-paper")
								: "text-graphite hover:text-ink",
						)}
					>
						<input
							type="radio"
							name={name}
							value={option.value}
							checked={option.value === value}
							onChange={() => onChange(option.value)}
							className="sr-only"
						/>
						{option.hint ? (
							<span className="flex flex-col py-1 leading-tight">
								{option.label} <span className="text-xs font-normal">{option.hint}</span>
							</span>
						) : option.count === undefined ? (
							option.label
						) : (
							<span className="flex flex-col leading-tight sm:flex-row sm:gap-1.5">
								{option.label} <span className="font-normal max-sm:text-sm">({option.count})</span>
							</span>
						)}
					</label>
				))}
			</div>
			{error && (
				<p id={`${name}-error`} className="text-xs font-semibold text-fail">
					{error}
				</p>
			)}
		</fieldset>
	);
}
