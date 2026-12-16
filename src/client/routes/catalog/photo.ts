/** Lado mayor y peso máximos de una foto antes de subirla (ADR 0014: R2 gratuito de 10 GB). */
export const PHOTO_MAX_SIDE = 1280;
export const PHOTO_TARGET_BYTES = 380 * 1024;

/**
 * Reduce la foto en el navegador: WebP de hasta 1.280 px, bajando la calidad
 * hasta que pese menos del límite que acepta el servidor.
 */
export async function compressPhoto(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	for (const quality of [0.82, 0.7, 0.55, 0.4]) {
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, "image/webp", quality),
		);
		if (blob && blob.size <= PHOTO_TARGET_BYTES) return blob;
	}
	const fallback = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, "image/jpeg", 0.5),
	);
	if (!fallback) throw new Error("No se pudo procesar la foto.");
	return fallback;
}
