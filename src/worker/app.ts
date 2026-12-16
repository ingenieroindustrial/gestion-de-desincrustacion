import { Hono } from "hono";

export const API_VERSION = "v1";

/** Aplicación Hono con todas las rutas de la API bajo `/api/v1`. */
export function createApp() {
	const app = new Hono();

	app.get(`/api/${API_VERSION}/health`, (c) =>
		c.json({ status: "ok", service: "gestion-desincrustacion", version: API_VERSION }),
	);

	app.notFound((c) =>
		c.json(
			{
				type: "about:blank",
				title: "Recurso no encontrado",
				status: 404,
				code: "not_found",
				detail: "La ruta solicitada no existe en la API.",
			},
			404,
			{ "content-type": "application/problem+json" },
		),
	);

	return app;
}
