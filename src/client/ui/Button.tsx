import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx.ts";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
/** `field`: 56 px para uso con guantes (§5.7). `desk`: 36 px en escritorio y 48 px en teléfono y tableta. */
export type ButtonSize = "field" | "desk";

const VARIANTS: Record<ButtonVariant, string> = {
	primary:
		"bg-brand text-on-brand border-brand shadow-(--shadow-control) hover:bg-brand-strong hover:border-brand-strong hover:-translate-y-0.5 active:translate-y-px active:shadow-(--shadow-pressed)",
	secondary:
		"bg-paper-raised/80 text-ink border-control/80 shadow-(--shadow-control) hover:bg-paper-raised hover:-translate-y-0.5 active:translate-y-px active:shadow-(--shadow-pressed)",
	quiet: "bg-transparent text-brand border-transparent hover:bg-highlight/60",
	danger:
		"bg-paper-raised text-fail-strong border-fail shadow-(--shadow-control) hover:bg-fail-wash hover:-translate-y-0.5 active:translate-y-px active:shadow-(--shadow-pressed)",
};

const SIZES: Record<ButtonSize, string> = {
	field: "min-h-14 px-5 text-lg gap-3",
	desk: "min-h-12 lg:min-h-9 px-3 text-sm gap-2",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	ref?: Ref<HTMLButtonElement>;
	variant?: ButtonVariant;
	size?: ButtonSize;
	icon?: ReactNode;
	/** Ocupa todo el ancho: acción principal en la zona del pulgar. */
	block?: boolean;
}

/** Clases de botón para usarlas también en enlaces con aspecto de botón. */
export function buttonClasses(
	variant: ButtonVariant = "primary",
	size: ButtonSize = "desk",
	block = false,
): string {
	return cx(
		"inline-flex items-center justify-center rounded-sm border font-semibold whitespace-nowrap no-underline",
		"transition-[background-color,border-color,transform,box-shadow] duration-(--duration-quick) ease-(--ease-settle)",
		"disabled:cursor-not-allowed disabled:opacity-45 disabled:translate-y-0",
		VARIANTS[variant],
		SIZES[size],
		block && "w-full",
	);
}

export function Button({
	variant = "primary",
	size = "desk",
	icon,
	block,
	className,
	children,
	type = "button",
	...rest
}: ButtonProps) {
	return (
		<button type={type} className={cx(buttonClasses(variant, size, block), className)} {...rest}>
			{icon && (
				<span aria-hidden="true" className="flex shrink-0">
					{icon}
				</span>
			)}
			{children}
		</button>
	);
}
