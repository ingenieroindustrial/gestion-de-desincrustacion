import { describe, expect, it } from "vite-plus/test";
import { uuidv7, workOrderCode } from "../../../src/shared/ids.ts";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuidv7", () => {
	it("tiene el formato de la versión 7 y la variante RFC", () => {
		expect(uuidv7()).toMatch(UUID_V7);
	});

	it("codifica el tiempo en los primeros 48 bits", () => {
		const id = uuidv7(0x0123456789ab, (b) => b.fill(0xff));
		expect(id).toBe("01234567-89ab-7fff-bfff-ffffffffffff");
	});

	it("ordena por tiempo de creación", () => {
		const a = uuidv7(1_000);
		const b = uuidv7(2_000);
		expect(a < b).toBe(true);
	});
});

describe("workOrderCode", () => {
	it("rellena el consecutivo a seis dígitos", () => {
		expect(workOrderCode(2026, 123)).toBe("DES-2026-000123");
	});
});
