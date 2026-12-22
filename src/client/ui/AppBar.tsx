import type { ReactNode } from "react";
import logoUrl from "../assets/logo-medical.png";
import { cx } from "./cx.ts";

/**
 * Barra superior: logo de Medical y nombre del producto. Con `glass` es una cápsula de
 * vidrio que flota sobre el contenido (ADR 0032); sin él, una banda con el filete de marca.
 */
export function AppBar({
	children,
	context,
	glass = false,
}: {
	children?: ReactNode;
	context?: string;
	/** Cápsula de vidrio, fija arriba. */
	glass?: boolean;
}) {
	return (
		<header
			className={
				glass
					? "dock dock-top sticky top-0 z-20 px-2 pt-2 md:px-4 md:pt-3 print:hidden"
					: "border-b border-rule bg-paper-raised"
			}
		>
			{!glass && <div className="h-1 bg-brand" />}
			<div
				className={cx("flex min-h-14 items-center gap-3 px-3 md:gap-4 md:px-5", glass && "glass")}
			>
				<img
					src={logoUrl}
					alt="Medical"
					width={67}
					height={48}
					className="h-10 w-auto shrink-0 night:rounded-xs night:bg-white night:p-0.5"
				/>
				<div className="flex min-w-0 flex-col border-l border-rule pl-3 md:pl-4">
					{/* En teléfono, en dos líneas: el nombre completo cabe sin cortarse. */}
					<span className="text-sm leading-tight font-semibold sm:truncate">
						Gestión de Desincrustación
					</span>
					{context && <span className="truncate text-xs text-ink/85 max-sm:hidden">{context}</span>}
				</div>
				<div className="ml-auto flex items-center gap-2">{children}</div>
			</div>
		</header>
	);
}
