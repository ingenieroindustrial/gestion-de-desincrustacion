import { XIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { cx } from "./cx.ts";

/**
 * Hoja lateral sobre `<dialog>` nativo: atrapa el foco, cierra con Escape y
 * devuelve el foco al control que la abrió. En escritorio flota separada del borde. En teléfono ocupa toda la pantalla.
 */
export function Dialog({
	open,
	onClose,
	title,
	description,
	children,
	footer,
}: {
	open: boolean;
	onClose: () => void;
	title: string;
	description?: ReactNode;
	children: ReactNode;
	footer?: ReactNode;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	useEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		if (open && !dialog.open) dialog.showModal();
		if (!open && dialog.open) dialog.close();
	}, [open]);
	return (
		<dialog
			ref={ref}
			aria-labelledby={titleId}
			onClose={onClose}
			className={cx(
				"sheet m-0 ml-auto h-dvh max-h-none w-full max-w-none p-0 text-ink backdrop:bg-night/35",
				"md:my-3 md:mr-3 md:h-[calc(100dvh-1.5rem)] md:w-[480px] md:rounded-lg md:border md:border-(--rim) md:shadow-(--shadow-float)",
			)}
		>
			{open && (
				<div className="flex h-full flex-col">
					<header className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
						<div className="flex min-w-0 flex-col gap-1">
							<h2 id={titleId} className="text-lg font-semibold">
								{title}
							</h2>
							{description && <div className="text-sm text-graphite">{description}</div>}
						</div>
						<button
							type="button"
							onClick={onClose}
							className="-mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-sm text-graphite hover:bg-paper-sunk hover:text-ink"
						>
							<XIcon aria-hidden="true" size={20} />
							<span className="sr-only">Cerrar</span>
						</button>
					</header>
					<div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
					{footer && (
						<footer className="flex flex-wrap items-center gap-3 border-t border-rule px-5 py-4">
							{footer}
						</footer>
					)}
				</div>
			)}
		</dialog>
	);
}
