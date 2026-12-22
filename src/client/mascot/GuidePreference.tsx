import { useState } from "react";
import { Checkbox } from "../ui/Select.tsx";
import { readGuideState, setGuideAuto } from "./guide-state.ts";

/** Perfil: si Zero aparece solo en la primera visita a cada módulo. Se guarda en el dispositivo. */
export function GuidePreference({ userId }: { userId: string }) {
	const [auto, setAuto] = useState(() => readGuideState(userId).auto);
	return (
		<section className="surface flex flex-col gap-2 p-4" aria-labelledby="zero">
			<h2 id="zero" className="text-base font-semibold">
				Explicaciones de Zero
			</h2>
			<Checkbox
				label="Mostrar la explicación al abrir un módulo por primera vez"
				hint="Con «¿Cómo funciona?», junto al título, la puedes ver cuando quieras."
				checked={auto}
				onChange={(checked) => {
					setGuideAuto(userId, checked);
					setAuto(checked);
				}}
			/>
		</section>
	);
}
