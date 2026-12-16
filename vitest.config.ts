import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig({
	test: {
		coverage: {
			provider: "v8",
			include: ["src/shared/**/*.ts"],
			exclude: ["src/shared/index.ts"],
			thresholds: { lines: 90, functions: 90, branches: 90, statements: 90 },
		},
		projects: [
			{
				// API y lógica del Worker, en el runtime real de Workers.
				plugins: [
					cloudflareTest(async () => ({
						config: true,
						// Las migraciones se leen en Node y se aplican dentro del Worker en tests/setup/worker.ts.
						miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations("db/migrations") } },
					})),
				],
				test: {
					name: "worker",
					include: ["tests/integration/**/*.test.ts"],
					setupFiles: ["tests/setup/worker.ts"],
				},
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
