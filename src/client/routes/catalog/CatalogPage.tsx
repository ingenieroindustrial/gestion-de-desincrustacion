import { ScreenSuspense } from "../../app/lazy.tsx";
import { Link, Outlet } from "@tanstack/react-router";
import { rolesOf, useSession } from "../../auth/session.ts";
import { PageHeader } from "../common/PageHeader.tsx";

export const CATALOG_TABS = [
	{ to: "/catalogo/estructura", label: "Estructura" },
	{ to: "/catalogo/activos", label: "Activos" },
	{ to: "/catalogo/tipos", label: "Tipos de activo" },
	{ to: "/catalogo/plantillas", label: "Plantillas" },
	{ to: "/catalogo/protocolos", label: "Protocolos" },
	{ to: "/catalogo/insumos", label: "Insumos" },
	{ to: "/catalogo/cuadrillas", label: "Cuadrillas" },
] as const;

/** Catálogo maestro (§4.1): pestañas por entidad; cada cambio queda en la bitácora. */
export function CatalogPage() {
	return (
		<>
			<PageHeader title="Catálogo" eyebrow="Datos maestros">
				Estructura física, activos, tipos, plantillas, protocolos, insumos y cuadrillas. Nada se
				borra: lo que ya no se usa se archiva.
			</PageHeader>
			<nav
				aria-label="Secciones del catálogo"
				className="overflow-x-auto border-b border-rule px-4 md:px-8"
			>
				<ul className="flex gap-1">
					{CATALOG_TABS.map((tab) => (
						<li key={tab.to}>
							<Link
								to={tab.to}
								className="flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-semibold whitespace-nowrap text-graphite no-underline hover:text-ink aria-[current=page]:border-ink aria-[current=page]:text-ink"
								activeProps={{ "aria-current": "page" }}
							>
								{tab.label}
							</Link>
						</li>
					))}
				</ul>
			</nav>
			<div className="px-4 py-6 md:px-8">
				<ScreenSuspense>
					<Outlet />
				</ScreenSuspense>
			</div>
		</>
	);
}

/** Roles de la sesión para las secciones (la API valida de nuevo). */
export function useCatalogRoles() {
	return rolesOf(useSession());
}
