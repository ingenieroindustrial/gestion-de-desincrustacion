/**
 * JSON canónico para la huella de lo que se firma (ADR 0023 y 0029): claves ordenadas, sin
 * espacios y sin `undefined`. Dos objetos con los mismos datos dan el mismo texto
 * sin importar el orden en que se armaron.
 */
export function canonicalJson(value: unknown): string {
	if (value === null || typeof value !== "object") {
		if (typeof value === "number" && !Number.isFinite(value))
			throw new Error("El JSON canónico no admite números no finitos.");
		if (value === undefined) return "null";
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
	const entries = Object.entries(value as Record<string, unknown>)
		.filter(([, v]) => v !== undefined)
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

/** SHA-256 en hexadecimal con WebCrypto (Workers, navegador y Node). */
export async function sha256Hex(
	data: string | ArrayBuffer | Uint8Array<ArrayBuffer>,
): Promise<string> {
	const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
