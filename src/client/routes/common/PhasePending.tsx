import { EmptyState } from "../../ui/Message.tsx";
import { PageHeader } from "./PageHeader.tsx";

const PHASES: Record<number, string> = {
	1: "Fase 1 · Catálogo y programación",
	2: "Fase 2 · Ejecución y luminometría",
	3: "Fase 3 · Verificación biomédica y entrega",
	4: "Fase 4 · Tablero, informes y notificaciones",
};

/** Sección prevista en el plan que aún no está construida. */
export function PhasePending({
	title,
	phase,
	description,
}: {
	title: string;
	phase: number;
	description: string;
}) {
	return (
		<>
			<PageHeader title={title} eyebrow={PHASES[phase]} />
			<div className="px-4 py-6 md:px-8">
				<EmptyState title="Esta sección llega en una fase siguiente">
					{description} Está planeada para la {PHASES[phase]}, después de aprobar la dirección
					visual de la Fase 0.
				</EmptyState>
			</div>
		</>
	);
}
