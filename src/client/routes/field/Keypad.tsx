import { BackspaceIcon } from "@phosphor-icons/react";
import { useEffect } from "react";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
export const MAX_DIGITS = 6;

const keyClass =
	"flex min-h-16 items-center justify-center rounded-md border border-rule bg-paper-raised font-mono text-3xl font-semibold text-ink shadow-(--shadow-key) select-none transition-[transform,box-shadow,background-color] duration-(--duration-quick) active:translate-y-0.5 active:bg-highlight active:shadow-(--shadow-pressed) disabled:opacity-40 disabled:shadow-none";

/**
 * Teclado numérico grande (teclas de 64 px) para registrar RLU con guantes (§5.7).
 * También acepta el teclado físico.
 */
export function Keypad({
	value,
	onChange,
	onSubmit,
	submitLabel,
	disabled = false,
}: {
	value: string;
	onChange: (next: string) => void;
	onSubmit: () => void;
	submitLabel: string;
	disabled?: boolean;
}) {
	const press = (digit: string) => {
		if (disabled) return;
		if (value.length >= MAX_DIGITS) return;
		onChange(value === "0" ? digit : value + digit);
	};
	const erase = () => !disabled && onChange(value.slice(0, -1));

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.target instanceof HTMLInputElement || event.metaKey || event.ctrlKey) return;
			if (/^[0-9]$/.test(event.key)) press(event.key);
			else if (event.key === "Backspace") erase();
			else if (event.key === "Enter" && value !== "" && !disabled) onSubmit();
			else return;
			event.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	return (
		<div className="grid grid-cols-3 gap-2" role="group" aria-label="Teclado numérico">
			{KEYS.map((digit) => (
				<button
					key={digit}
					type="button"
					className={keyClass}
					onClick={() => press(digit)}
					disabled={disabled}
				>
					{digit}
				</button>
			))}
			<button
				type="button"
				className={keyClass}
				onClick={erase}
				disabled={disabled || value === ""}
				aria-label="Borrar último dígito"
			>
				<BackspaceIcon aria-hidden size={30} />
			</button>
			<button type="button" className={keyClass} onClick={() => press("0")} disabled={disabled}>
				0
			</button>
			<button
				type="button"
				onClick={onSubmit}
				disabled={disabled || value === ""}
				className="flex min-h-16 items-center justify-center rounded-md bg-brand px-2 text-lg font-semibold text-on-brand shadow-[0_1px_0_rgb(255_255_255/0.2)_inset,0_2px_0_var(--color-brand-strong),0_4px_10px_rgb(15_35_64/0.15)] select-none transition-[transform,box-shadow] duration-(--duration-quick) active:translate-y-0.5 active:shadow-(--shadow-pressed) disabled:opacity-40 disabled:shadow-none"
			>
				{submitLabel}
			</button>
		</div>
	);
}
