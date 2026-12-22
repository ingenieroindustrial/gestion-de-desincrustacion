import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite-plus";

/**
 * Cada icono de Phosphor trae sus seis pesos. La interfaz usa solo regular (§5), fill y bold,
 * así que se quitan duotone, light y thin antes de empaquetar: ahorra JS inicial en las
 * vistas de campo (presupuesto de §10). Un icono pedido con un peso quitado no se dibuja.
 */
function phosphorWeights(): Plugin {
	const unused = /\n {2}\[\n {4}"(duotone|light|thin)",\n[\s\S]*?\n {2}\](,?)(?=\n)/g;
	return {
		name: "phosphor-weights",
		enforce: "pre",
		transform(code, id) {
			if (!/@phosphor-icons\/react\/dist\/defs\/[^/]+\.es\.js$/.test(id)) return null;
			return { code: code.replace(unused, ""), map: null };
		},
	};
}

export default defineConfig({
	plugins: [phosphorWeights(), react(), tailwindcss(), cloudflare()],
	fmt: { useTabs: true, ignorePatterns: ["docs/**", "**/*.md", ".mcp.json", ".cloudflare/**"] },
	lint: {
		options: { typeAware: true, typeCheck: true },
	},
});
