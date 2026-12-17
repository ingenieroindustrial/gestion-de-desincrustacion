/**
 * Código de verificación del acta (ADR 0023): 12 caracteres de base 32 de Crockford
 * (sin I, L, O ni U) = 60 bits aleatorios, en grupos de 4 para leerlo en voz alta.
 */
export const VERIFICATION_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const LENGTH = 12;

export function newVerificationCode(
	random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> = (b) =>
		crypto.getRandomValues(b),
): string {
	const bytes = random(new Uint8Array(LENGTH));
	let code = "";
	for (const b of bytes) code += VERIFICATION_ALPHABET[b & 31];
	return formatVerificationCode(code);
}

export function formatVerificationCode(raw: string): string {
	return raw.match(/.{1,4}/g)?.join("-") ?? raw;
}

/**
 * Normaliza lo que alguien escribió o leyó del QR: mayúsculas, sin guiones ni espacios,
 * y las letras que se confunden pasan a su dígito (O→0, I/L→1). Devuelve null si no es válido.
 */
export function normalizeVerificationCode(input: string): string | null {
	const raw = input.toUpperCase().replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1");
	if (raw.length !== LENGTH) return null;
	for (const ch of raw) if (!VERIFICATION_ALPHABET.includes(ch)) return null;
	return formatVerificationCode(raw);
}
