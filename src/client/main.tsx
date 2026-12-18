import "./zod-config.ts";
import "./styles/app.css";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { router } from "./app/router.tsx";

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
