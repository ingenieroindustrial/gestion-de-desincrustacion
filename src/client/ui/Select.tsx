import { CaretDownIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { type SelectHTMLAttributes, useId } from "react";
import { cx } from "./cx.ts";

interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
	label: string;
	options: ReadonlyArray<{ value: string; label: string }>;
	/** Texto de la opción vacía; si se omite, no hay opción vacía. */
	placeholder?: string;
	hint?: string | undefined;
	error?: string | undefined;
	/** `field`: 56 px, para las vistas de campo. */
	size?: "field" | "desk";
}

/** Lista desplegable nativa con la misma anatomía que `Field` (etiqueta, ayuda y error). */
export function Select({
	label,
	options,
	placeholder,
	hint,
	error,
	className,
	size = "desk",
	id,
	...rest
}: SelectProps) {
	const autoId = useId();
	const selectId = id ?? autoId;
	const hintId = `${selectId}-ayuda`;
	const errorId = `${selectId}-error`;
	const describedBy = [hint && !error ? hintId : null, error ? errorId : null]
		.filter(Boolean)
		.join(" ");
	return (
		<div className={cx("flex flex-col gap-1.5", className)}>
			<label
				htmlFor={selectId}
				className={cx("font-semibold", size === "field" ? "text-base" : "text-sm")}
			>
				{label}
			</label>
			<div
				className={cx(
					"relative flex items-center rounded-sm border bg-paper-raised",
					"focus-within:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)]",
					error ? "border-2 border-fail" : "border-control",
				)}
			>
				<select
					id={selectId}
					aria-invalid={error ? true : undefined}
					aria-describedby={describedBy || undefined}
					className={cx(
						"w-full min-w-0 appearance-none bg-transparent pr-8 pl-3 text-ink focus:outline-none",
						size === "field" ? "min-h-14 text-base" : "min-h-12 text-base lg:min-h-9 lg:text-sm",
					)}
					{...rest}
				>
					{placeholder !== undefined && <option value="">{placeholder}</option>}
					{options.map((o) => (
						<option key={o.value} value={o.value}>
							{o.label}
						</option>
					))}
				</select>
				<CaretDownIcon
					aria-hidden
					size={14}
					className="pointer-events-none absolute right-3 text-graphite"
				/>
			</div>
			{hint && !error && (
				<p id={hintId} className="text-xs text-graphite">
					{hint}
				</p>
			)}
			{error && (
				<p
					id={errorId}
					role="alert"
					className="flex items-start gap-1.5 text-xs font-semibold text-fail"
				>
					<WarningCircleIcon aria-hidden size={16} className="mt-0.5 shrink-0" />
					{error}
				</p>
			)}
		</div>
	);
}

/** Casilla de 20 px separada de sus vecinas (WCAG 2.5.8), con etiqueta clicable de 36 px. */
export function Checkbox({
	label,
	checked,
	onChange,
	hint,
}: {
	label: string;
	checked: boolean;
	onChange: (value: boolean) => void;
	hint?: string | undefined;
}) {
	return (
		<label className="flex min-h-12 items-start gap-2 py-3.5 text-sm lg:min-h-9 lg:py-2">
			<input
				type="checkbox"
				className="size-5 shrink-0 accent-brand"
				checked={checked}
				onChange={(e) => onChange(e.target.checked)}
			/>
			<span>
				{label}
				{hint && <span className="block text-xs text-graphite">{hint}</span>}
			</span>
		</label>
	);
}
