import { describe, expect, it } from "vite-plus/test";
import { assetQrUrl, qrPath, tokenFromQr } from "../../../src/shared/asset-qr.ts";

const token = "0b8c2f9e-3a41-4d2c-9a77-5e1f0c2d3b4a";

describe("QR de activos", () => {
	it("arma la URL y recupera el token", () => {
		const url = assetQrUrl("https://app.example/", token);
		expect(url).toBe(`https://app.example/a/${token}`);
		expect(tokenFromQr(url)).toBe(token);
		expect(tokenFromQr(` ${token.toUpperCase()} `)).toBe(token);
		expect(tokenFromQr(`${url}?x=1`)).toBe(token);
		expect(tokenFromQr("https://otro.example/a/no-es-token")).toBeNull();
		expect(tokenFromQr("HAB-101")).toBeNull();
	});

	it("traza tramos horizontales de módulos oscuros", () => {
		expect(
			qrPath([
				[true, true, false, true],
				[false, false, false, false],
				[false, true, true, true],
			]),
		).toBe("M0 0h2v1h-2zM3 0h1v1h-1zM1 2h3v1h-3z");
	});
});
