// Service worker de Gestión de Desincrustación (§4.3): la app abre sin señal.
// Solo guarda la aplicación (HTML, JS, CSS, fuentes e iconos). Los datos de campo
// viven en IndexedDB y la API nunca se guarda aquí.
// Subir la versión borra las copias anteriores en cada dispositivo.
const CACHE = "gd-app-v2";
const SHELL = ["/", "/manifest.webmanifest", "/icon-192.png"];

/**
 * Mientras se publica una versión, un archivo que aún no llega al servidor se responde con la
 * página de inicio (HTML, 200). Guardarla como si fuera el archivo dejaba la app en blanco.
 */
const isHtml = (response) => (response.headers.get("content-type") ?? "").includes("text/html");

self.addEventListener("install", (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
	self.skipWaiting();
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

	// Navegación: primero la red; sin señal, la copia de la aplicación.
	if (request.mode === "navigate") {
		event.respondWith(
			fetch(request)
				.then((response) => {
					if (response.ok && isHtml(response)) {
						const copy = response.clone();
						void caches.open(CACHE).then((cache) => cache.put("/", copy));
					}
					return response;
				})
				.catch(() => caches.match("/").then((r) => r ?? Response.error())),
		);
		return;
	}

	// Archivos con huella (/assets/…): primero la copia, luego la red.
	event.respondWith(
		caches.match(request).then(
			(cached) =>
				cached ??
				fetch(request).then((response) => {
					if (isHtml(response)) return Response.error();
					if (response.ok) {
						const copy = response.clone();
						void caches.open(CACHE).then((cache) => cache.put(request, copy));
					}
					return response;
				}),
		),
	);
});
