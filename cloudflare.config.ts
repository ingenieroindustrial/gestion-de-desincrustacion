import { defineConfig } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

/**
 * Configuración de Cloudflare (cf 1.x).
 * Modos: development (local), test (Vitest), staging y production (`--mode`).
 * Las previews de cada PR usan `isPreview`.
 * D1, R2 y Queues se agregan en los PR siguientes (ver plan de la Fase 0).
 */
export default defineConfig(({ mode, isPreview }) => {
	const environment = isPreview ? "preview" : (mode ?? "development");
	// Las previews de cada PR se publican como versiones del Worker de staging.
	const name =
		environment === "production"
			? "gestion-desincrustacion"
			: environment === "staging" || environment === "preview"
				? "gestion-desincrustacion-staging"
				: "gestion-desincrustacion-dev";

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
			env: {},
		},
	};
});
