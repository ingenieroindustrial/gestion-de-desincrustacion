import { z } from "zod";

/** Hora local de Bogotá en formato 24 h (HH:MM). */
export const hhmmSchema = z
	.string()
	.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Escribe la hora en formato de 24 horas, por ejemplo 07:30.");

/** Fecha de calendario sin hora (AAAA-MM-DD), como se guarda en la base. */
export const isoDateSchema = z.iso.date({ error: "La fecha no es válida." });

/** Minutos desde la medianoche de una hora HH:MM. */
export const minutesOfDay = (hhmm: string): number => {
	const [h, m] = hhmm.split(":").map(Number);
	return (h ?? 0) * 60 + (m ?? 0);
};
