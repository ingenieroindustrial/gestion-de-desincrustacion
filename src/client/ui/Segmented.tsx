import { useId } from "react";
import { cx } from "./cx.ts";

/**
 * Selector de opciones excluyentes (radio nativo, navegable con flechas).
 * Con `size="field"` cada opción mide 56 px para guantes.
 */
export function Segmented<T extends string>({
	legend,
	options,
	value,
	onChange,
	size = "desk",
}: {
	legend: string;
	options: ReadonlyArray<{ value: T; label: string }>;
	value: T;
	onChange: (value: T) => void;
	size?: "field" | "desk";
}) {
	const name = useId();
	return (
		<fieldset className="flex flex-col gap-1.5">
			<legend className={cx("mb-1.5 font-semibold", size === "field" ? "text-base" : "text-sm")}>
				{legend}
			</legend>
			{/* En pantallas angostas las opciones pasan a otra línea en lugar de desbordar. */}
			<div className="flex flex-wrap rounded-sm border border-control bg-paper-raised p-0.5">
				{options.map((option) => (
					<label
						key={option.value}
						className={cx(
							"relative flex flex-1 cursor-pointer items-center justify-center rounded-xs px-3 text-center font-semibold whitespace-nowrap",
							"has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
							size === "field" ? "min-h-13 text-base" : "min-h-8 text-sm",
							option.value === value ? "bg-ink text-paper" : "text-graphite hover:text-ink",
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
						{option.label}
					</label>
				))}
			</div>
		</fieldset>
	);
}
