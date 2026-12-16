/**
 * Contenido del QR de un activo (§4.1). Es una URL para que la cámara del teléfono
 * abra la app; el escáner de campo (Fase 2) toma solo el token del final.
 */
export const ASSET_QR_PATH = "/a/";

export function assetQrUrl(origin: string, qrToken: string): string {
	return `${origin.replace(/\/+$/, "")}${ASSET_QR_PATH}${qrToken}`;
}

const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Extrae el token de lo que leyó un escáner: la URL completa o el token solo. */
export function tokenFromQr(scanned: string): string | null {
	const text = scanned.trim();
	const candidate = text.includes(ASSET_QR_PATH)
		? (text.split(ASSET_QR_PATH).pop() ?? "").split(/[?#/]/)[0]
		: text;
	return candidate && TOKEN.test(candidate) ? candidate.toLowerCase() : null;
}

/**
 * Trazado SVG de una matriz QR: un rectángulo por cada tramo horizontal de
 * módulos oscuros. Menos nodos que un cuadrado por módulo y bordes nítidos al imprimir.
 */
export function qrPath(modules: ReadonlyArray<ReadonlyArray<boolean>>): string {
	const parts: string[] = [];
	modules.forEach((row, y) => {
		let x = 0;
		while (x < row.length) {
			if (!row[x]) {
				x++;
				continue;
			}
			const start = x;
			while (x < row.length && row[x]) x++;
			parts.push(`M${start} ${y}h${x - start}v1h-${x - start}z`);
		}
	});
	return parts.join("");
}
