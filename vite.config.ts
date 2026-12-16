import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [react(), tailwindcss(), cloudflare()],
	fmt: { useTabs: true, ignorePatterns: ["docs/**", "**/*.md", ".mcp.json", ".cloudflare/**"] },
	lint: {
		options: { typeAware: true, typeCheck: true },
	},
});
