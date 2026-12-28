import { describe, expect, it } from "vite-plus/test";
import { signatureSvg } from "../../../src/shared/round/schemas.ts";
import { traceSignature } from "../../../src/shared/signature/trace.ts";

/** Hoja con sombra de izquierda a derecha y tinta donde diga `ink`. */
function page(width: number, height: number, ink: (x: number, y: number) => boolean) {
	const pixels = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const level = ink(x, y) ? 40 : 250 - Math.round((x / width) * 60);
			pixels.set([level, level, level, 255], (y * width + x) * 4);
		}
	return pixels;
}

describe("firma escaneada a trazos", () => {
	it("deja solo la tinta, recortada, en el formato que acepta la ronda", () => {
		const svg = traceSignature(
			page(200, 100, (x, y) => x > 40 && x < 160 && Math.abs(y - 50 - 20 * Math.sin(x / 12)) < 2),
			200,
			100,
		);
		expect(signatureSvg.safeParse(svg).success).toBe(true);
		const [width = 0, height = 0] = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg ?? "") ?? [])
			.slice(1)
			.map(Number);
		expect(width / height).toBeGreaterThan(1.8);
		expect(width / height).toBeLessThan(3.5);
	});

	it("conserva el hueco de una letra cerrada", () => {
		const ring = (x: number, y: number) => Math.abs(Math.hypot(x - 50, y - 50) - 25) < 4;
		const path = / d="([^"]+)"/.exec(traceSignature(page(100, 100, ring), 100, 100) ?? "");
		expect(path?.[1]?.match(/M/g)).toHaveLength(2);
	});

	it("un cruce en diagonal y una mancha suelta no rompen el trazo", () => {
		const cross = (x: number, y: number) =>
			(x > 20 && x < 80 && (Math.abs(x - y) < 1 || x + y === 100)) || (x === 5 && y === 5);
		expect(signatureSvg.safeParse(traceSignature(page(100, 100, cross), 100, 100)).success).toBe(
			true,
		);
	});

	it("una hoja en blanco no es una firma", () => {
		expect(
			traceSignature(
				page(120, 60, () => false),
				120,
				60,
			),
		).toBeNull();
	});
});
