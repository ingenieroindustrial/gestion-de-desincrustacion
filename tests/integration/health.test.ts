import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";

describe("API /api/v1", () => {
	it("responde el estado del servicio", async () => {
		const response = await exports.default.fetch("https://example.com/api/v1/health");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			status: "ok",
			service: "gestion-desincrustacion",
			version: "v1",
		});
	});

	it("devuelve problem+json en español para rutas inexistentes", async () => {
		const response = await exports.default.fetch("https://example.com/api/v1/no-existe");
		expect(response.status).toBe(404);
		expect(response.headers.get("content-type")).toContain("application/problem+json");
		const body = (await response.json()) as { code: string; title: string };
		expect(body.code).toBe("not_found");
		expect(body.title).toBe("Recurso no encontrado");
	});
});
