import { type ComponentType, Suspense, lazy, type ReactNode } from "react";

/**
 * Carga diferida de una pantalla exportada con nombre. Las pantallas de escritorio
 * viajan en fragmentos aparte: el operario en el teléfono solo descarga las de campo.
 */
// `any` en la restricción: cada pantalla conserva sus props en el tipo M[K].
export function lazyNamed<M extends Record<K, ComponentType<any>>, K extends keyof M>(
	load: () => Promise<M>,
	key: K,
) {
	return lazy(() => load().then((m) => ({ default: m[key] })));
}

/** Espera de una pantalla diferida: texto discreto, sin parpadeo de esqueletos. */
export function ScreenSuspense({ children }: { children: ReactNode }) {
	return (
		<Suspense
			fallback={
				<p role="status" className="px-4 py-6 text-sm text-graphite md:px-8">
					Cargando…
				</p>
			}
		>
			{children}
		</Suspense>
	);
}
