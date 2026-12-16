import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { App } from "../../../src/client/app/App.tsx";

describe("App", () => {
	it("muestra el nombre del producto", () => {
		render(<App />);
		expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
			"Gestión de Desincrustación",
		);
	});
});
