import type { ReactNode } from "react";

/** Encabezado de página sobre papel milimetrado: título, contexto y acciones a la derecha. */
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
		<header className="relative flex flex-wrap items-end justify-between gap-4 border-b border-rule bg-paper-raised px-4 py-5 md:px-8 md:py-6 print:hidden">
			<div aria-hidden="true" className="graph-paper pointer-events-none absolute inset-0" />
			<div className="relative flex min-w-0 flex-col gap-1">
				{eyebrow && <p className="eyebrow">{eyebrow}</p>}
				<h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
				{children && <div className="max-w-prose text-sm text-graphite">{children}</div>}
			</div>
			{actions && <div className="relative flex flex-wrap items-center gap-2">{actions}</div>}
		</header>
	);
}
