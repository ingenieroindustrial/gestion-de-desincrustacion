import { z } from "zod";

/** Hora local de Bogotá en formato 24 h (HH:MM). */
export const hhmmSchema = z
	.string()
	.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Escriba la hora en formato de 24 horas, por ejemplo 07:30.");

/** Fecha de calendario sin hora (AAAA-MM-DD), como se guarda en la base. */
export const isoDateSchema = z.iso.date({ error: "La fecha no es válida." });

/** Días ISO de trabajo (1 = lunes … 7 = domingo) guardados como texto separado por comas. */
export const workDaysSchema = z
	.string()
	.regex(
		/^[1-7](,[1-7])*$/,
		"Indique los días de trabajo como números del 1 (lunes) al 7 (domingo).",
	)
	.refine((v) => new Set(v.split(",")).size === v.split(",").length, "Hay días repetidos.");

/** Convierte "1,2,3" en [1, 2, 3]. */
export const parseWorkDays = (value: string): number[] => value.split(",").map(Number);

/** Minutos desde la medianoche de una hora HH:MM. */
export const minutesOfDay = (hhmm: string): number => {
	const [h, m] = hhmm.split(":").map(Number);
	return (h ?? 0) * 60 + (m ?? 0);
};

/** Una ventana horaria válida termina después de empezar (no cruza la medianoche). */
export const timeWindowSchema = z
	.object({ start: hhmmSchema, end: hhmmSchema })
	.refine((w) => minutesOfDay(w.end) > minutesOfDay(w.start), {
		message: "La hora de fin debe ser posterior a la de inicio.",
		path: ["end"],
	});
