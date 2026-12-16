import { describe, expect, it } from "vite-plus/test";
import { PRODUCT_NAME } from "../../../src/shared/index.ts";

describe("shared", () => {
	it("expone el nombre del producto", () => {
		expect(PRODUCT_NAME).toBe("Gestión de Desincrustación");
	});
});
