import type { ReactNode } from "react";

/** Encabezado de página: título, contexto y acciones a la derecha. */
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
		<header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule px-4 py-5 md:px-8">
			<div className="flex min-w-0 flex-col gap-1">
				{eyebrow && <p className="eyebrow">{eyebrow}</p>}
				<h1 className="text-2xl font-semibold">{title}</h1>
				{children && <div className="text-sm text-graphite">{children}</div>}
			</div>
			{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
		</header>
	);
}
