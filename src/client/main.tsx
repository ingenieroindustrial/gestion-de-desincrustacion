import "./zod-config.ts";
import "./styles/app.css";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { router } from "./app/router.tsx";

// Una pestaña abierta desde antes de publicar una versión pide pantallas que ya no existen:
// se recarga una sola vez para tomar la versión nueva.
window.addEventListener("vite:preloadError", (event) => {
	const last = Number(sessionStorage.getItem("recarga-por-version") ?? 0);
	if (Date.now() - last < 60_000) return;
	sessionStorage.setItem("recarga-por-version", String(Date.now()));
	event.preventDefault();
	window.location.reload();
});

const root = document.getElementById("root");
if (!root) throw new Error("No se encontró el elemento raíz de la aplicación.");

createRoot(root).render(
	<StrictMode>
		<RouterProvider router={router} />
	</StrictMode>,
);

// La app abre sin señal en campo (§4.3). En desarrollo no se registra para no guardar copias viejas.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
	window.addEventListener("load", () => {
		void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
	});
}
