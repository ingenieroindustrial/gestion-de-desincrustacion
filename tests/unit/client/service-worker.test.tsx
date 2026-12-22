import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import source from "../../../public/sw.js?raw";

type Listener = (event: Record<string, unknown>) => void;

/** Ejecuta `public/sw.js` con una caché y una red de mentira. */
function worker(network: (url: string) => Response) {
	const listeners = new Map<string, Listener>();
	const stored = new Map<string, Response>();
	const urlOf = (r: Request | string) => new URL(typeof r === "string" ? r : r.url, ORIGIN).href;
	const cache = {
		put: (r: Request | string, response: Response) => {
			stored.set(urlOf(r), response);
			return Promise.resolve();
		},
	};
	const caches = {
		open: () => Promise.resolve(cache),
		match: (r: Request | string) => Promise.resolve(stored.get(urlOf(r))?.clone()),
	};
	const self = {
		location: { origin: ORIGIN },
		addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
	};
	runInNewContext(source, {
		self,
		caches,
		URL,
		Response,
		fetch: (r: Request) => Promise.resolve(network(r.url)),
	});
	return {
		stored,
		get: async (path: string, mode = "no-cors") => {
			let answer: Promise<Response> | undefined;
			listeners.get("fetch")?.({
				request: { method: "GET", url: ORIGIN + path, mode },
				respondWith: (r: Promise<Response>) => {
					answer = r;
				},
			});
			const response = await answer;
			await Promise.resolve();
			return response;
		},
	};
}
const ORIGIN = "https://app.test";
const reply = (body: string, type: string) =>
	new Response(body, { headers: { "content-type": type } });

describe("service worker", () => {
	it("no guarda la página de inicio en lugar de un archivo que aún no se publica", async () => {
		let published = false;
		const sw = worker(() =>
			published ? reply("app()", "text/javascript") : reply("<!doctype html>", "text/html"),
		);
		expect((await sw.get("/assets/index-nuevo.js"))?.type).toBe("error");
		expect(sw.stored.size).toBe(0);
		published = true;
		expect(await (await sw.get("/assets/index-nuevo.js"))?.text()).toBe("app()");
		expect(sw.stored.size).toBe(1);
	});

	it("una página con error no reemplaza la copia para trabajar sin señal", async () => {
		const sw = worker(() => new Response("caído", { status: 503 }));
		await sw.get("/", "navigate");
		expect(sw.stored.size).toBe(0);
	});
});
