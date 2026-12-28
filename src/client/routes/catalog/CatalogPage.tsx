import { ScreenSuspense } from "../../app/lazy.tsx";
import { Link, Outlet } from "@tanstack/react-router";
import { rolesOf, useSession } from "../../auth/session.ts";
import { PageHeader } from "../common/PageHeader.tsx";

export const CATALOG_TABS = [
	{ to: "/catalogo/estructura", label: "Estructura" },
	{ to: "/catalogo/activos", label: "Áreas" },
	{ to: "/catalogo/equipos", label: "Equipos por área" },
	{ to: "/catalogo/tipos", label: "Tipos de área" },
	{ to: "/catalogo/plantillas", label: "Plantillas" },
	{ to: "/catalogo/protocolos", label: "Protocolos" },
	{ to: "/catalogo/insumos", label: "Insumos" },
] as const;

/** Catálogo maestro (§4.1): pestañas por entidad; cada cambio queda en la bitácora. */
export function CatalogPage() {
	return (
		<>
			<PageHeader guide="catalog" title="Catálogo" eyebrow="Datos maestros">
				Estructura física, áreas, tipos, plantillas, protocolos e insumos. Nada se borra: lo que ya
				no se usa se archiva.
			</PageHeader>
			<nav
				aria-label="Secciones del catálogo"
				className="px-4 pt-2 md:px-8 lg:border-b lg:border-rule lg:pt-0"
			>
				<ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:gap-1">
					{CATALOG_TABS.map((tab) => (
						<li key={tab.to}>
							<Link
								to={tab.to}
								className="flex min-h-12 items-center justify-center rounded-sm border border-control/80 bg-paper-raised/80 px-3 text-sm font-semibold whitespace-nowrap text-graphite no-underline hover:text-ink aria-[current=page]:border-ink max-lg:aria-[current=page]:bg-ink max-lg:aria-[current=page]:text-paper lg:min-h-11 lg:rounded-none lg:border-0 lg:border-b-2 lg:border-transparent lg:bg-transparent lg:aria-[current=page]:text-ink"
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
