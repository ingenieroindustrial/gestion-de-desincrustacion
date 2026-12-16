/**
 * Reglas de credenciales compartidas por el cliente y el Worker (ADR 0002 y 0015).
 * Los usuarios y contraseñas se generan por defecto y el Administrador puede
 * cambiarlos. Los valores de la política llegan desde la configuración.
 */

/** Alfabeto sin caracteres que se confunden al dictarlos (0/O, 1/l/I). */
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

type RandomSource = (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
const defaultRandom: RandomSource = (b) => crypto.getRandomValues(b);

function randomIndex(max: number, random: RandomSource): number {
	// Muestreo por rechazo para no sesgar el alfabeto.
	const limit = 256 - (256 % max);
	for (;;) {
		const [value] = random(new Uint8Array(1));
		if (value !== undefined && value < limit) return value % max;
	}
}

/**
 * Contraseña temporal de 3 grupos de 4 caracteres (p. ej. `Kp7m-Qx3r-Tz9w`),
 * unos 69 bits de entropía. Siempre incluye mayúscula, minúscula y dígito.
 */
export function generatePassword(random: RandomSource = defaultRandom): string {
	for (;;) {
		const chars = Array.from(
			{ length: 12 },
			() => PASSWORD_ALPHABET[randomIndex(PASSWORD_ALPHABET.length, random)] as string,
		);
		const value = chars.join("");
		if (/[A-Z]/.test(value) && /[a-z]/.test(value) && /\d/.test(value)) {
			return `${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8)}`;
		}
	}
}

/** Quita tildes y caracteres no alfanuméricos: "José Peña" → "jose pena". */
function normalizeName(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, " ")
		.trim();
}

export const USERNAME_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;

/**
 * Usuario por defecto `nombre.apellido`; si ya existe agrega un consecutivo
 * (`laura.gomez2`). En nombres colombianos de 4 palabras el primer apellido es
 * la tercera; con 3 palabras se toma la segunda.
 */
export function generateUsername(fullName: string, taken: ReadonlySet<string>): string {
	const words = normalizeName(fullName).split(/\s+/).filter(Boolean);
	const first = words[0] ?? "usuario";
	const surname = words.length >= 4 ? words[2] : words[1];
	const base = surname ? `${first}.${surname}` : first;
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) {
		const candidate = `${base}${n}`;
		if (!taken.has(candidate)) return candidate;
	}
}

export interface PasswordPolicy {
	minLength: number;
}

export type PasswordProblem = "too_short" | "too_long" | "same_as_username" | "needs_variety";

/** Devuelve los problemas de una contraseña nueva; vacío si cumple la política. */
export function checkPassword(
	password: string,
	username: string,
	policy: PasswordPolicy,
): PasswordProblem[] {
	const problems: PasswordProblem[] = [];
	if (password.length < policy.minLength) problems.push("too_short");
	// Límite para que PBKDF2 no procese entradas enormes.
	if (password.length > 128) problems.push("too_long");
	if (password.toLowerCase().includes(username.toLowerCase())) problems.push("same_as_username");
	const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
	if (classes < 2) problems.push("needs_variety");
	return problems;
}

export const PASSWORD_PROBLEM_MESSAGES: Record<PasswordProblem, string> = {
	too_short: "La contraseña es demasiado corta.",
	too_long: "La contraseña no puede superar 128 caracteres.",
	same_as_username: "La contraseña no puede contener el nombre de usuario.",
	needs_variety: "Combine al menos dos tipos: minúsculas, mayúsculas, números o símbolos.",
};
