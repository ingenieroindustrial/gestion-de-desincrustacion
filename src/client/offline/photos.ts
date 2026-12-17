import { PHOTO_MAX_BYTES, PHOTO_MAX_SIDE } from "../../shared/field/schemas.ts";

/** Reduce la foto en el teléfono antes de guardarla en la cola (§4.3, ADR 0014). */
export async function compressPhoto(file: Blob): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	const width = Math.round(bitmap.width * scale);
	const height = Math.round(bitmap.height * scale);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("El navegador no permite procesar fotos.");
	context.drawImage(bitmap, 0, 0, width, height);
	bitmap.close();
	for (const quality of [0.72, 0.6, 0.45]) {
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, "image/jpeg", quality),
		);
		if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
	}
	throw new Error("La foto sigue siendo muy pesada. Tómela de nuevo con menos detalle.");
}

/** Huella SHA-256 en hexadecimal: R2 la verifica al recibir la foto. */
export async function sha256Hex(blob: Blob): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
