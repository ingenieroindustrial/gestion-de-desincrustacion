/** Integridad de los registros de campo (ALCOA+, §4.3). Funciones puras. */

/** Tolerancia para relojes de teléfono adelantados. */
export const CLOCK_SKEW_MS = 5 * 60_000;

export type CapturedAtCheck =
	| { ok: true; late: boolean }
	| { ok: false; code: "future_capture" | "backdate_requires_justification"; message: string };

/**
 * Valida la hora en que el teléfono capturó un registro frente a la hora del servidor.
 * Un registro más viejo que `maxBackdateHours` solo se acepta con justificación.
 */
export function checkCapturedAt(
	capturedAt: string,
	receivedAt: string,
	maxBackdateHours: number,
	justification?: string | null,
): CapturedAtCheck {
	const captured = Date.parse(capturedAt);
	const received = Date.parse(receivedAt);
	if (captured - received > CLOCK_SKEW_MS) {
		return {
			ok: false,
			code: "future_capture",
			message: "La hora del teléfono está adelantada. Corrija la hora del dispositivo y repita.",
		};
	}
	const late = received - captured > maxBackdateHours * 3_600_000;
	if (late && !justification?.trim()) {
		return {
			ok: false,
			code: "backdate_requires_justification",
			message: `El registro tiene más de ${maxBackdateHours} horas. Explique por qué se registra tarde.`,
		};
	}
	return { ok: true, late };
}

/** Un estado funcional que bloquea la entrega deja el equipo «no apto» (ADR 0022). */
export function isBlockingState(functionalState: string, blocking: ReadonlyArray<string>): boolean {
	const key = functionalState.trim().toLowerCase();
	return blocking.some((b) => b.trim().toLowerCase() === key);
}

export interface EquipmentEntryLike {
	assetId: string;
	physicalState: string;
	functionalState: string;
}

/**
 * Revisa que se registre cada equipo esperado una sola vez y con opciones configuradas.
 * Devuelve los mensajes por campo (vacío si todo está bien).
 */
export function equipmentEntryErrors(
	expectedIds: ReadonlyArray<string>,
	entries: ReadonlyArray<EquipmentEntryLike>,
	options: { physicalStates: ReadonlyArray<string>; functionalStates: ReadonlyArray<string> },
): Record<string, string[]> {
	const errors: Record<string, string[]> = {};
	const add = (field: string, message: string) => {
		(errors[field] ??= []).push(message);
	};
	const expected = new Set(expectedIds);
	const seen = new Set<string>();
	entries.forEach((entry, i) => {
		if (!expected.has(entry.assetId))
			add(`equipment.${i}.assetId`, "Este equipo no es de la orden.");
		if (seen.has(entry.assetId)) add(`equipment.${i}.assetId`, "El equipo está repetido.");
		seen.add(entry.assetId);
		if (!options.physicalStates.includes(entry.physicalState))
			add(`equipment.${i}.physicalState`, "Elija un estado físico de la lista.");
		if (!options.functionalStates.includes(entry.functionalState))
			add(`equipment.${i}.functionalState`, "Elija un estado funcional de la lista.");
	});
	const missing = [...expected].filter((id) => !seen.has(id)).length;
	if (missing > 0)
		add(
			"equipment",
			missing === 1
				? "Falta registrar el estado de 1 equipo."
				: `Falta registrar el estado de ${missing} equipos.`,
		);
	return errors;
}
