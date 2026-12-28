import { FileArrowUpIcon } from "@phosphor-icons/react";
import { useId } from "react";
import { type ButtonVariant, buttonClasses } from "./Button.tsx";
import { cx } from "./cx.ts";

/** Botón que abre el selector de archivos. El mismo archivo se puede volver a elegir. */
export function FileButton({
	children,
	accept,
	variant = "primary",
	disabled = false,
	onFile,
}: {
	children: string;
	accept: string;
	variant?: ButtonVariant;
	disabled?: boolean;
	onFile: (file: File) => void;
}) {
	const inputId = useId();
	return (
		<label
			htmlFor={inputId}
			className={cx(
				buttonClasses(variant),
				"cursor-pointer gap-2 has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-highlight),0_0_0_3px_var(--color-ink)]",
				disabled && "pointer-events-none opacity-45",
			)}
		>
			<FileArrowUpIcon aria-hidden="true" size={18} />
			{children}
			<input
				id={inputId}
				type="file"
				accept={accept}
				className="sr-only"
				disabled={disabled}
				onChange={(e) => {
					const file = e.target.files?.[0];
					e.target.value = "";
					if (file) onFile(file);
				}}
			/>
		</label>
	);
}

export const XLSX_ACCEPT =
	".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
