import { describe, expect, it } from "vite-plus/test";
import { hashSecret, needsRehash, verifySecret } from "../../src/worker/security/password.ts";

describe("hash de contraseñas (PBKDF2)", () => {
	it("verifica la contraseña correcta y rechaza la incorrecta", async () => {
		const stored = await hashSecret("Clave-Segura-2026", 1_000);
		expect(stored).toMatch(/^pbkdf2_sha256\$1000\$[\w-]+\$[\w-]+$/);
		expect(await verifySecret("Clave-Segura-2026", stored)).toBe(true);
		expect(await verifySecret("clave-segura-2026", stored)).toBe(false);
	});

	it("usa una sal distinta en cada hash", async () => {
		expect(await hashSecret("igual", 1_000)).not.toBe(await hashSecret("igual", 1_000));
	});

	it("rechaza formatos desconocidos o dañados", async () => {
		expect(await verifySecret("x", "bcrypt$10$abc$def")).toBe(false);
		expect(await verifySecret("x", "pbkdf2_sha256$0$abc$def")).toBe(false);
		expect(await verifySecret("x", "pbkdf2_sha256$1000$")).toBe(false);
	});

	it("pide recalcular cuando sube el número de iteraciones", async () => {
		const stored = await hashSecret("x", 1_000);
		expect(needsRehash(stored, 100_000)).toBe(true);
		expect(needsRehash(stored, 1_000)).toBe(false);
	});
});

describe("iteraciones configuradas", () => {
	it("usa el valor del entorno y rechaza valores inseguros", async () => {
		const { configuredIterations } = await import("../../src/worker/security/password.ts");
		expect(configuredIterations({ AUTH_PBKDF2_ITERATIONS: "150000" })).toBe(150_000);
		expect(configuredIterations({ AUTH_PBKDF2_ITERATIONS: "100" })).toBe(100_000);
		expect(configuredIterations({})).toBe(100_000);
	});
});
