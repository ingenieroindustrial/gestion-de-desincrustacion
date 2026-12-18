import { createApp } from "./app.ts";
import { CRON_RECOMPUTE_LIMIT, recomputeDirtyKpis } from "./jobs/kpi.ts";
import { scanNotifications } from "./jobs/notifications.ts";

const app = createApp();

export default {
	fetch: app.fetch,
	/**
	 * Cron cada 15 minutos (ADR 0024): recalcula los agregados marcados y crea las
	 * notificaciones pendientes. Todo el cálculo ocurre en D1.
	 */
	async scheduled(_controller, env, ctx) {
		ctx.waitUntil(
			Promise.all([
				recomputeDirtyKpis(env.DB, CRON_RECOMPUTE_LIMIT),
				scanNotifications(env.DB),
			]).then(([kpi, created]) => {
				console.log(JSON.stringify({ job: "cron", kpi, notifications: created }));
			}),
		);
	},
} satisfies ExportedHandler<Env>;
