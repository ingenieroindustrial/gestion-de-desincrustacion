import { traceSignature } from "../../../shared/signature/trace.ts";

/** Lado mayor de la imagen al vectorizar: basta para el tamaño en que se imprime la firma. */
const MAX_SIDE = 600;

/** Pasa la imagen de una firma a trazos; `null` si no se puede abrir o no tiene tinta legible. */
export async function traceImage(image: Blob): Promise<string | null> {
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(image);
	} catch {
		return null;
	}
	const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (ctx) {
		// Un PNG transparente se lee sobre papel blanco.
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.imageSmoothingQuality = "high";
		ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	}
	bitmap.close();
	const pixels = ctx?.getImageData(0, 0, canvas.width, canvas.height).data;
	return pixels ? traceSignature(pixels, canvas.width, canvas.height) : null;
}
