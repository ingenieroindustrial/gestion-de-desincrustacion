import type { ReactNode } from "react";

/** Encabezado de página directo sobre el fondo con luz: título, contexto y acciones a la derecha
 * (debajo, a lo ancho y todas iguales, en teléfono y tableta). */
export function PageHeader({
	title,
	eyebrow,
	actions,
	children,
}: {
	title: string;
	eyebrow?: string | undefined;
	actions?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<header className="flex flex-wrap items-end justify-between gap-4 px-4 pt-6 pb-2 md:px-8 md:pt-8 print:hidden">
			<div className="flex min-w-0 flex-col gap-1">
				{eyebrow && <p className="eyebrow">{eyebrow}</p>}
				<h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
				{children && <div className="max-w-prose text-sm text-graphite">{children}</div>}
			</div>
			{actions && <div className="controls flex flex-wrap items-center gap-2">{actions}</div>}
		</header>
	);
}
