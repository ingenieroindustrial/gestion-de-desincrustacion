import { cloudflareTest } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig({
	test: {
		projects: [
			{
				// API y lógica del Worker, en el runtime real de Workers.
				plugins: [cloudflareTest({ config: true })],
				test: { name: "worker", include: ["tests/integration/**/*.test.ts"] },
			},
			{
				// Módulos puros compartidos (src/shared).
				test: { name: "shared", include: ["tests/unit/shared/**/*.test.ts"], environment: "node" },
			},
			{
				// Componentes de React.
				plugins: [react()],
				test: {
					name: "client",
					include: ["tests/unit/client/**/*.test.tsx"],
					environment: "jsdom",
					setupFiles: ["tests/setup/client.ts"],
				},
			},
		],
	},
});
