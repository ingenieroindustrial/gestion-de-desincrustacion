import type { ReactNode } from "react";
import logoUrl from "../assets/logo-medical.png";

/**
 * Barra superior: filete de marca de 4 px, logo de Medical y nombre del producto.
 * El azul se usa plano (§5.6), nunca en degradado.
 */
export function AppBar({ children, context }: { children?: ReactNode; context?: string }) {
	return (
		<header className="border-b border-rule bg-paper-raised">
			<div className="h-1 bg-brand" />
			<div className="flex min-h-14 items-center gap-4 px-4 md:px-6">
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
					{context && <span className="truncate text-xs text-graphite">{context}</span>}
				</div>
				<div className="ml-auto flex items-center gap-2">{children}</div>
			</div>
		</header>
	);
}
