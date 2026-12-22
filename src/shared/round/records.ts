/** Integridad de los registros de campo (ALCOA+, §4.3). Funciones puras. */

/** Tolerancia para relojes de teléfono adelantados. */
export const CLOCK_SKEW_MS = 5 * 60_000;

/**
 * ¿La hora capturada está en el futuro? Pasa cuando el teléfono tiene el reloj adelantado.
 * Los registros tardíos sí se aceptan: se guardan la hora del teléfono y la del servidor.
 */
export const isFutureCapture = (capturedAt: string, receivedAt: string): boolean =>
	Date.parse(capturedAt) - Date.parse(receivedAt) > CLOCK_SKEW_MS;

/** Clave de idempotencia de una mutación sin conexión (§8): 8 a 100 caracteres seguros. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,100}$/;
export const isIdempotencyKey = (value: string | null | undefined): value is string =>
	typeof value === "string" && IDEMPOTENCY_KEY.test(value);
