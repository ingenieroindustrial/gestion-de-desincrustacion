import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import * as schema from "../../db/schema/index.ts";
import type { AppEnv } from "./env.ts";
import { ApiError, onError, problemResponse } from "./http/problem.ts";
import { adminUserRoutes } from "./routes/admin-users.ts";
import { authRoutes } from "./routes/auth.ts";
import { catalogRoutes } from "./routes/catalog.ts";
import {
	holidayRoutes,
	scheduleBatchRoutes,
	scheduleImportRoutes,
	scheduleLoadRoutes,
	schedulePlanRoutes,
} from "./routes/schedule-plans.ts";
import { savedFilterRoutes, workOrderRoutes } from "./routes/work-orders.ts";
import { requestRoutes } from "./routes/requests.ts";
import { dashboardRoutes } from "./routes/dashboard.ts";
import { configRoutes } from "./routes/config.ts";
import { notificationRoutes } from "./routes/notifications.ts";
import { orderDetailRoutes } from "./routes/order-detail.ts";
import { reportRoutes } from "./routes/reports.ts";
import { fieldRoutes } from "./routes/field.ts";
import { followUpRoutes } from "./routes/follow-up.ts";
import { handoverRoutes, publicVerifyRoutes, signaturePolicyRoutes } from "./routes/handover.ts";

export const API_VERSION = "v1";

/** Aplicación Hono con todas las rutas de la API bajo `/api/v1`. */
export function createApp() {
	const app = new Hono<AppEnv>();

	app.use(requestId({ generator: () => crypto.randomUUID() }));
	// La API solo responde JSON: sin marcos, sin scripts y sin caché.
	app.use(
		secureHeaders({
			contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
			strictTransportSecurity: "max-age=63072000; includeSubDomains",
			referrerPolicy: "no-referrer",
		}),
	);
	app.use(async (c, next) => {
		await next();
		c.header("cache-control", "no-store");
	});
	// Rechaza envíos de otro origen (complementa la cookie SameSite=Strict).
	app.use(csrf());
	// Las escrituras solo aceptan JSON, lo que impide envíos desde formularios HTML.
	app.use(async (c, next) => {
		const method = c.req.method;
		if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
			const type = c.req.header("content-type") ?? "";
			const length = c.req.header("content-length");
			// Excepciones: la foto de referencia de un punto de control y las fotos de campo se suben como imagen.
			const isPhoto =
				type.startsWith("image/") &&
				((method === "PUT" && c.req.path.endsWith("/reference-photo")) ||
					(method === "POST" && /^\/api\/v1\/field\/orders\/[^/]+\/photos$/.test(c.req.path)));
			if (
				!isPhoto &&
				!type.startsWith("application/json") &&
				length !== undefined &&
				length !== "0"
			) {
				throw new ApiError(
					415,
					"unsupported_media_type",
					"Formato no admitido",
					"Envíe los datos como application/json.",
				);
			}
		}
		await next();
	});
	app.use(async (c, next) => {
		c.set("db", drizzle(c.env.DB, { schema }));
		await next();
	});

	app.get(`/api/${API_VERSION}/health`, (c) =>
		c.json({ status: "ok", service: "gestion-desincrustacion", version: API_VERSION }),
	);
	app.route(`/api/${API_VERSION}/auth`, authRoutes);
	app.route(`/api/${API_VERSION}/admin/users`, adminUserRoutes);
	app.route(`/api/${API_VERSION}/field`, fieldRoutes);
	app.route(`/api/${API_VERSION}/dashboard`, dashboardRoutes);
	app.route(`/api/${API_VERSION}/catalog`, catalogRoutes);
	app.route(`/api/${API_VERSION}/work-orders`, workOrderRoutes);
	app.route(`/api/${API_VERSION}/saved-filters`, savedFilterRoutes);
	app.route(`/api/${API_VERSION}/schedule-plans`, schedulePlanRoutes);
	app.route(`/api/${API_VERSION}/schedule-batches`, scheduleBatchRoutes);
	app.route(`/api/${API_VERSION}/schedule`, scheduleLoadRoutes);
	app.route(`/api/${API_VERSION}/holidays`, holidayRoutes);
	app.route(`/api/${API_VERSION}/schedule-imports`, scheduleImportRoutes);
	app.route(`/api/${API_VERSION}/requests`, requestRoutes);
	app.route(`/api/${API_VERSION}/follow-up`, followUpRoutes);
	app.route(`/api/${API_VERSION}/handover`, handoverRoutes);
	app.route(`/api/${API_VERSION}/admin/signature-policies`, signaturePolicyRoutes);
	app.route(`/api/${API_VERSION}/public/verify`, publicVerifyRoutes);
	app.route(`/api/${API_VERSION}/admin/config`, configRoutes);
	app.route(`/api/${API_VERSION}/notifications`, notificationRoutes);
	app.route(`/api/${API_VERSION}/orders`, orderDetailRoutes);
	app.route(`/api/${API_VERSION}/reports`, reportRoutes);

	app.onError(onError);
	app.notFound((c) =>
		problemResponse(c, {
			title: "Recurso no encontrado",
			status: 404,
			code: "not_found",
			detail: "La ruta solicitada no existe en la API.",
		}),
	);

	return app;
}
