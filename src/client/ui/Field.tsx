import { EyeIcon, EyeSlashIcon, WarningCircleIcon } from "@phosphor-icons/react";
import {
	type InputHTMLAttributes,
	type ReactNode,
	type TextareaHTMLAttributes,
	useId,
	useState,
} from "react";
import { cx } from "./cx.ts";

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
	label: string;
	hint?: ReactNode | undefined;
	error?: string | undefined;
	size?: "field" | "desk";
	/** Sufijo visible dentro del control, p. ej. "RLU". */
	suffix?: string;
}

/**
 * Campo con etiqueta siempre visible, ayuda y error que dice qué pasó y cómo
 * resolverlo (§5.7). El error se anuncia a lectores de pantalla. Las contraseñas llevan un
 * botón para verlas u ocultarlas; siempre empiezan ocultas.
 */
export function Field({
	label,
	hint,
	error,
	size = "desk",
	suffix,
	className,
	id,
	type,
	...rest
}: FieldProps) {
	const autoId = useId();
	const inputId = id ?? autoId;
	const hintId = `${inputId}-ayuda`;
	const errorId = `${inputId}-error`;
	const [revealed, setRevealed] = useState(false);
	const isPassword = type === "password";
	const Eye = revealed ? EyeSlashIcon : EyeIcon;
	const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");

	return (
		<div className={cx("flex flex-col gap-1.5", className)}>
			<label
				htmlFor={inputId}
				className={cx("font-semibold", size === "field" ? "text-base" : "text-sm")}
			>
				{label}
			</label>
			<div
				className={cx(
					"flex items-center rounded-sm border bg-paper-raised",
					"focus-within:shadow-[0_0_0_1px_var(--color-paper),0_0_0_4px_var(--color-highlight),0_0_0_5px_var(--color-ink)]",
					error ? "border-fail border-2" : "border-control",
				)}
			>
				<input
					id={inputId}
					type={isPassword && revealed ? "text" : type}
					{...(isPassword ? { autoCapitalize: "none", spellCheck: false } : {})}
					aria-invalid={error ? true : undefined}
					aria-describedby={describedBy || undefined}
					className={cx(
						"w-full min-w-0 bg-transparent px-3 text-ink placeholder:text-graphite/70 focus:outline-none focus-visible:shadow-none",
						size === "field" ? "min-h-14 text-lg" : "min-h-12 text-base lg:min-h-9 lg:text-sm",
					)}
					{...rest}
				/>
				{suffix && (
					<span className="pr-3 font-mono text-sm text-graphite" aria-hidden="true">
						{suffix}
					</span>
				)}
				{isPassword && (
					<button
						type="button"
						onClick={() => setRevealed((v) => !v)}
						aria-label={`${revealed ? "Ocultar" : "Mostrar"} ${label.toLowerCase()}`}
						aria-controls={inputId}
						className="flex min-h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-sm text-graphite transition-colors hover:text-ink"
					>
						<Eye aria-hidden="true" size={22} />
					</button>
				)}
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
					<WarningCircleIcon aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
					{error}
				</p>
			)}
		</div>
	);
}

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
	label: string;
	hint?: ReactNode | undefined;
	error?: string | undefined;
	size?: "field" | "desk";
}

/** Texto de varias líneas, con la misma anatomía que `Field`. */
export function TextArea({
	label,
	hint,
	error,
	size = "desk",
	className,
	rows = 3,
	...rest
}: TextAreaProps) {
	const id = useId();
	const noteId = `${id}-nota`;
	return (
		<div className={cx("flex flex-col gap-1.5", className)}>
			<label
				htmlFor={id}
				className={cx("font-semibold", size === "field" ? "text-base" : "text-sm")}
			>
				{label}
			</label>
			<textarea
				id={id}
				rows={rows}
				aria-invalid={error ? true : undefined}
				aria-describedby={hint || error ? noteId : undefined}
				className={cx(
					"w-full rounded-sm border bg-paper-raised px-3 py-2 text-ink placeholder:text-graphite/70",
					size === "field" ? "text-lg" : "text-base lg:text-sm",
					error ? "border-2 border-fail" : "border-control",
				)}
				{...rest}
			/>
			{(error || hint) && (
				<p
					id={noteId}
					role={error ? "alert" : undefined}
					className={cx("text-xs", error ? "font-semibold text-fail" : "text-graphite")}
				>
					{error || hint}
				</p>
			)}
		</div>
	);
}
