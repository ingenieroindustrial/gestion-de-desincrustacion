/**
 * Contraseñas y PIN de firma con PBKDF2-SHA256 de WebCrypto (nativo del runtime,
 * sin dependencias). Formato almacenado: `pbkdf2_sha256$<iteraciones>$<sal>$<hash>`
 * con sal y hash en base64url. Las iteraciones quedan en el hash para poder
 * subirlas después sin invalidar las contraseñas existentes (ADR 0014).
 */
const ALGORITHM = "pbkdf2_sha256";
const SALT_BYTES = 16;
const HASH_BYTES = 32;
export const DEFAULT_ITERATIONS = 100_000;

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const b of bytes) binary += String.fromCharCode(b);
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
	const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

async function derive(
	secret: string,
	salt: Uint8Array<ArrayBuffer>,
	iterations: number,
): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey("raw", encoder.encode(secret), "PBKDF2", false, [
		"deriveBits",
	]);
	const bits = await crypto.subtle.deriveBits(
		{ name: "PBKDF2", hash: "SHA-256", salt, iterations },
		key,
		HASH_BYTES * 8,
	);
	return new Uint8Array(bits);
}

/** Comparación en tiempo constante para no filtrar información por tiempos. */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
	return diff === 0;
}

export async function hashSecret(secret: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
	const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
	const hash = await derive(secret, salt, iterations);
	return `${ALGORITHM}$${iterations}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

export async function verifySecret(secret: string, stored: string): Promise<boolean> {
	const [algorithm, iterationsText, saltText, hashText] = stored.split("$");
	const iterations = Number(iterationsText);
	if (algorithm !== ALGORITHM || !Number.isInteger(iterations) || iterations < 1) return false;
	if (!saltText || !hashText) return false;
	const expected = fromBase64Url(hashText);
	const actual = await derive(secret, fromBase64Url(saltText), iterations);
	return constantTimeEqual(actual, expected);
}

/** Iteraciones configuradas en el entorno, con un mínimo de seguridad. */
export function configuredIterations(env: { AUTH_PBKDF2_ITERATIONS?: string }): number {
	const value = Number(env.AUTH_PBKDF2_ITERATIONS);
	return Number.isInteger(value) && value >= 10_000 ? value : DEFAULT_ITERATIONS;
}

/** Indica si un hash debe recalcularse porque usa menos iteraciones que las actuales. */
export function needsRehash(stored: string, iterations = DEFAULT_ITERATIONS): boolean {
	return Number(stored.split("$")[1]) < iterations;
}
