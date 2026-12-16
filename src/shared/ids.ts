/**
 * Genera un UUIDv7 (RFC 9562): 48 bits de tiempo Unix en ms + aleatorio.
 * Ordenable por tiempo, ideal como clave primaria en D1.
 */
export function uuidv7(
	now: number = Date.now(),
	random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> = (b) =>
		crypto.getRandomValues(b),
): string {
	const bytes = random(new Uint8Array(16));
	let ts = now;
	for (let i = 5; i >= 0; i--) {
		bytes[i] = ts % 256;
		ts = Math.floor(ts / 256);
	}
	bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70;
	bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Código legible de OD: DES-2026-000123. */
export function workOrderCode(year: number, sequence: number): string {
	return `DES-${year}-${String(sequence).padStart(6, "0")}`;
}
