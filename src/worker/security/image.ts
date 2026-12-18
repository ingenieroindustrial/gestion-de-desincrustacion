/**
 * Comprueba que los bytes sean de verdad la imagen que dice el encabezado (Fase 5).
 * El tipo lo envía el cliente; sin esta revisión R2 guardaría cualquier archivo con
 * la etiqueta de imagen. Solo mira la firma inicial: no gasta CPU (ADR 0014).
 */
export function matchesImageType(bytes: ArrayBuffer, type: string): boolean {
	const b = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 12));
	const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
	switch (type) {
		case "image/jpeg":
			return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
		case "image/png":
			return ascii(1, 4) === "PNG" && b[0] === 0x89;
		case "image/webp":
			return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
		default:
			return false;
	}
}
