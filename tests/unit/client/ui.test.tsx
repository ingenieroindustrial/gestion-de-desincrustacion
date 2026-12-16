import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { Field } from "../../../src/client/ui/Field.tsx";
import { Indicator } from "../../../src/client/ui/Indicator.tsx";
import { OrderStateBadge } from "../../../src/client/ui/OrderStateBadge.tsx";
import { Reading } from "../../../src/client/ui/Reading.tsx";
import { Segmented } from "../../../src/client/ui/Segmented.tsx";

describe("Lectura", () => {
	it("muestra el valor con separador de miles y el resultado en texto", () => {
		render(
			<Reading value={1840} limits={{ passMax: 250, cautionMax: null }} label="Baranda de cama" />,
		);
		expect(screen.getByRole("figure", { name: "Baranda de cama: 1.840 RLU" })).toBeInTheDocument();
		expect(screen.getByText("No conforme")).toBeInTheDocument();
	});

	it("usa la banda de precaución cuando el juego de umbrales la tiene", () => {
		render(<Reading value={80} limits={{ passMax: 50, cautionMax: 100 }} label="Atril" />);
		expect(screen.getByText("Precaución")).toBeInTheDocument();
	});
});

describe("Indicador", () => {
	it("dice si la variación mejora aunque la cifra baje", () => {
		render(
			<Indicator
				label="Tasa de reproceso"
				value={0.096}
				target={0.15}
				previous={0.19}
				trend={[0.21, 0.19, 0.096]}
				higherIsBetter={false}
			/>,
		);
		expect(screen.getByText(/\(mejora\)/)).toBeInTheDocument();
		expect(screen.getByText("· cumple")).toBeInTheDocument();
	});
});

describe("Campo", () => {
	it("asocia la ayuda y el error al control y anuncia el error", () => {
		const { rerender } = render(<Field label="Lote de hisopos" hint="Está en la caja." />);
		const input = screen.getByLabelText("Lote de hisopos");
		expect(input).toHaveAccessibleDescription("Está en la caja.");
		rerender(<Field label="Lote de hisopos" hint="Está en la caja." error="El lote no existe." />);
		expect(input).toHaveAttribute("aria-invalid", "true");
		expect(screen.getByRole("alert")).toHaveTextContent("El lote no existe.");
	});
});

describe("Selector", () => {
	it("usa radios nativos con nombre de grupo", () => {
		let value = "room";
		render(
			<Segmented
				legend="Tipo de activo"
				value="room"
				onChange={(v) => {
					value = v;
				}}
				options={[
					{ value: "room", label: "Habitación" },
					{ value: "equipment", label: "Equipo" },
				]}
			/>,
		);
		expect(screen.getByRole("radio", { name: "Habitación" })).toBeChecked();
		fireEvent.click(screen.getByRole("radio", { name: "Equipo" }));
		expect(value).toBe("equipment");
	});
});

describe("Estado de OD", () => {
	it("muestra la etiqueta en español", () => {
		render(<OrderStateBadge status="pending_biomed" />);
		expect(screen.getByText("Pendiente de verificación biomédica")).toBeInTheDocument();
	});
});
