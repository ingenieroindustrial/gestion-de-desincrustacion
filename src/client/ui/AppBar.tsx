import type { ReactNode } from "react";
import logoUrl from "../assets/logo-medical.png";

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
					? "glass sticky top-2 z-20 mx-2 mt-2 md:top-3 md:mx-4 md:mt-3 print:hidden"
					: "border-b border-rule bg-paper-raised"
			}
		>
			{!glass && <div className="h-1 bg-brand" />}
			<div className="flex min-h-14 items-center gap-4 px-3 md:px-5">
				<img
					src={logoUrl}
					alt="Medical"
					width={67}
					height={48}
					className="h-10 w-auto night:rounded-xs night:bg-white night:p-0.5"
				/>
				<div className="flex min-w-0 flex-col border-l border-rule pl-4">
					<span className="truncate text-sm font-semibold leading-tight">
						Gestión de Desincrustación
					</span>
					{context && <span className="truncate text-xs text-ink/85">{context}</span>}
				</div>
				<div className="ml-auto flex items-center gap-2">{children}</div>
			</div>
		</header>
	);
}
