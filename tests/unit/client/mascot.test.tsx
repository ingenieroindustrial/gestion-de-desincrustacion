import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { queryClient, sessionQuery } from "../../../src/client/auth/session.ts";
import { MODULE_POSE } from "../../../src/client/mascot/guide-state.ts";
import { GUIDES } from "../../../src/client/mascot/guides.ts";
import { NAV } from "../../../src/shared/auth/roles.ts";
import { PageHeader } from "../../../src/client/routes/common/PageHeader.tsx";

const mount = () =>
	render(
		<QueryClientProvider client={queryClient}>
			<PageHeader title="Dashboard" guide="dashboard" />
		</QueryClientProvider>,
	);
const title = (i: 0 | 1 | 2) => GUIDES.dashboard[i].title;
const button = (name: string) => screen.getByRole("button", { name });

// La tarjeta viaja en un fragmento aparte: se deja cargada para no medir la descarga.
beforeAll(() => import("../../../src/client/mascot/GuideCard.tsx"));
beforeEach(() => {
	localStorage.clear();
	queryClient.setQueryData(sessionQuery.queryKey, {
		id: "u1",
		username: "laura.gomez",
		fullName: "Laura Gómez",
		mustChangePassword: false,
		roles: [],
	});
});

it("cada módulo del menú tiene su propia pose (ADR 0041)", () => {
	const { inventory, roundReport, ...modules } = MODULE_POSE;
	expect(new Set(Object.values(modules)).size).toBe(NAV.length);
	expect([inventory, roundReport]).toEqual([modules.schedule, modules.round]);
});

describe("Zero explica cada módulo (ADR 0040)", () => {
	it("aparece solo la primera vez y no insiste", async () => {
		const first = mount();
		expect(await screen.findByRole("region", { name: title(0) })).toBeInTheDocument();
		first.unmount();
		mount();
		expect(button("¿Cómo funciona?")).toHaveAttribute("aria-expanded", "false");
	});

	it("recorre los pasos, se cierra y se abre de nuevo con su botón", async () => {
		mount();
		await screen.findByRole("region", { name: title(0) });
		fireEvent.click(button("Siguiente"));
		fireEvent.click(button("Siguiente"));
		expect(screen.getByRole("heading", { name: title(2) })).toBeInTheDocument();
		fireEvent.click(button("Entendido"));
		expect(screen.queryByRole("region")).toBeNull();
		expect(button("¿Cómo funciona?")).toHaveFocus();
		fireEvent.click(button("¿Cómo funciona?"));
		expect(await screen.findByRole("region", { name: title(0) })).toHaveFocus();
	});

	it("«No volver a mostrar» lo calla en todos los módulos", async () => {
		const first = mount();
		await screen.findByRole("region");
		fireEvent.click(button("No volver a mostrar"));
		first.unmount();
		render(
			<QueryClientProvider client={queryClient}>
				<PageHeader title="Órdenes" guide="orders" />
			</QueryClientProvider>,
		);
		expect(button("¿Cómo funciona?")).toHaveAttribute("aria-expanded", "false");
	});
});
