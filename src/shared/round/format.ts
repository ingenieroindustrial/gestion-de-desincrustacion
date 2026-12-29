import { ROUND_TITLE } from "./schemas.ts";

/**
 * Encabezado de control documental del formato institucional (ADR 0047), copiado tal cual del
 * original. El código no trae número en el original; al recibirlo se completa aquí.
 */
export const ROUND_FORMAT = {
	kind: "FORMATO",
	process: "GESTION DE LA TECNOLOGIA / BIOMEDICA",
	title: ROUND_TITLE,
	code: "CODIGO: GTC-TEB-FOR- RONDA ACTIVIDADES DESINCRUSTACIÓN",
	version: "VERSION: 001",
	dates: [
		["FECHA ELABORACION", "ABRIL 27 DE 2026"],
		["FECHA REVISIÓN", "ABRIL 27 DE 2026"],
		["FECHA APROBACIÓN", "ABRIL 27 DE 2026"],
	],
	pages: "PÁGINAS: 1",
	status: "ESTADO: Vigente",
	responsibles: [
		["ELABORÓ:", "COORDINADOR ING BIOMEDICA"],
		["REVISÓ:", "COORDINADOR DE CALIDAD"],
		["APROBÓ:", "DIRECTOR CIENTIFICO"],
	],
	/** Pie de cada hoja, con el logo «Vigilado Supersalud» a la izquierda (ADR 0051). */
	privacy:
		"La información personal en este documento será tratada y protegida de acuerdo con nuestras políticas de protección de datos personales.",
	copy: "COPIA CONTROLADA",
} as const;
