import { describe, expect, it } from "vite-plus/test";
import {
	checkPassword,
	generatePassword,
	generateUsername,
	USERNAME_PATTERN,
} from "../../../src/shared/auth/credentials.ts";

describe("generatePassword", () => {
	it("produce tres grupos de cuatro caracteres sin ambigüedades", () => {
		for (let i = 0; i < 50; i++) {
			const value = generatePassword();
			expect(value).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
			expect(value).not.toMatch(/[01OIl]/);
			expect(value).toMatch(/[A-Z]/);
			expect(value).toMatch(/[a-z]/);
			expect(value).toMatch(/\d/);
		}
	});

	it("descarta bytes sesgados y reintenta si falta variedad", () => {
		// 255 se rechaza por sesgo; luego solo "A" (sin variedad) y luego una secuencia válida.
		const sequence = [
			255,
			...Array<number>(12).fill(0),
			0,
			24,
			49,
			0,
			24,
			49,
			0,
			24,
			49,
			0,
			24,
			49,
		];
		let i = 0;
		const random = (b: Uint8Array<ArrayBuffer>) => {
			b[0] = sequence[i++] ?? 0;
			return b;
		};
		expect(generatePassword(random)).toBe("Aa2A-a2Aa-2Aa2");
	});
});

describe("generateUsername", () => {
	it("usa nombre y primer apellido sin tildes", () => {
		expect(generateUsername("Laura Gómez", new Set())).toBe("laura.gomez");
		expect(generateUsername("José Andrés Peña Ruiz", new Set())).toBe("jose.pena");
		expect(generateUsername("María Torres Díaz", new Set())).toBe("maria.torres");
		expect(generateUsername("Cher", new Set())).toBe("cher");
		expect(generateUsername("  ", new Set())).toBe("usuario");
	});

	it("agrega un consecutivo si el usuario ya existe", () => {
		expect(generateUsername("Laura Gómez", new Set(["laura.gomez", "laura.gomez2"]))).toBe(
			"laura.gomez3",
		);
	});

	it("genera usuarios con el patrón permitido", () => {
		expect(generateUsername("Ana-María O'Neil", new Set())).toMatch(USERNAME_PATTERN);
	});
});

describe("checkPassword", () => {
	const policy = { minLength: 10 };

	it("acepta una contraseña que cumple la política", () => {
		expect(checkPassword("Kp7m-Qx3r-Tz9w", "laura.gomez", policy)).toEqual([]);
	});

	it("reporta cada problema", () => {
		expect(checkPassword("corta", "x", policy)).toEqual(["too_short", "needs_variety"]);
		expect(checkPassword("laura.gomez2026", "laura.gomez", policy)).toEqual(["same_as_username"]);
		expect(checkPassword(`Aa1${"x".repeat(130)}`, "u", policy)).toEqual(["too_long"]);
	});
});
