import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

/**
 * Configuración de Cloudflare (cf 1.x).
 * Modos: development (local), test (Vitest), staging y production (`--mode`).
 * Las previews de cada PR usan `isPreview`.
 * Cada entorno tiene su propia D1 y su propio bucket R2 (privado). Las previews
 * comparten una D1 y un bucket de preview con datos ficticios (ADR 0014).
 */
/** D1 compartida de las previews (datos ficticios). El id no es secreto. */
const PREVIEW_D1_ID = "13ab2870-ef4e-4105-afc9-081ef6505fa9";

export default defineConfig(({ mode, isPreview }) => {
	const environment = isPreview ? "preview" : (mode ?? "development");
	// Las previews de cada PR se publican como versiones del Worker de staging.
	const name =
		environment === "production"
			? "gestion-desincrustacion"
			: environment === "staging" || environment === "preview"
				? "gestion-desincrustacion-staging"
				: "gestion-desincrustacion-dev";
	const resourceSuffix =
		environment === "development" || environment === "test" ? "dev" : environment;

	return {
		worker: {
			name,
			compatibilityDate: "2026-12-08",
			entrypoint,
			assets: {
				notFoundHandling: "single-page-application",
				runWorkerFirst: ["/api/*"],
			},
			observability: { enabled: true },
			// Un solo cron (el plan gratuito admite 5 por cuenta): recalcula agregados y crea
			// notificaciones; el resumen diario sale en el primer ciclo después de su hora (ADR 0024).
			// Las previews no admiten `triggers` (son versiones del Worker de staging, que ya tiene el
			// cron); allí el tablero procesa las marcas pendientes al abrirse.
			...(isPreview ? {} : { triggers: [triggers.scheduled({ schedule: "*/15 * * * *" })] }),
			env: {
				// Las previews se enlazan por id, como pide la guía de Worker Previews: con solo el
				// nombre, la preview respondía 500 en cada consulta (lo detectó el humo de la Fase 5).
				DB: isPreview
					? bindings.d1({ name: "gestion-desincrustacion-preview", id: PREVIEW_D1_ID })
					: bindings.d1({ name: `gestion-desincrustacion-${resourceSuffix}` }),
				FILES: bindings.r2({ name: `gestion-desincrustacion-${resourceSuffix}` }),
				// Browser Run para el acta PDF (ADR 0023). Plan gratuito: 10 min de navegador al día.
				BROWSER: bindings.browser(),
				APP_ENV: bindings.text(environment),
				// Iteraciones de PBKDF2 para contraseñas nuevas. Se ajusta según el CPU
				// medido (límite de 10 ms del plan gratuito); cada hash guarda las suyas (ADR 0015).
				AUTH_PBKDF2_ITERATIONS: bindings.text("100000"),
				// Límite de intentos de ingreso por IP (Fase 5): complementa el bloqueo por cuenta,
				// que no frena a quien prueba muchas cuentas distintas desde el mismo equipo.
				LOGIN_LIMITER: bindings.rateLimit({
					namespace: environment === "production" ? "5101" : "5102",
					simple: { limit: 20, period: 60 },
				}),
			},
		},
	};
});
