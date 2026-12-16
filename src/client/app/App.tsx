import { Link } from "@tanstack/react-router";
import { AppBar } from "../ui/AppBar.tsx";

/**
 * Inicio provisional. El ingreso y los layouts por rol llegan en el PR 8.
 */
export function App() {
	return (
		<div className="min-h-dvh">
			<AppBar context="Medical · Fase 0" />
			<main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10 md:px-6">
				<h1 className="text-2xl font-semibold">Gestión de Desincrustación</h1>
				<p className="text-graphite">
					La aplicación está en construcción (Fase 0). El sistema de diseño se puede revisar en{" "}
					<Link to="/design">/design</Link>.
				</p>
			</main>
		</div>
	);
}
