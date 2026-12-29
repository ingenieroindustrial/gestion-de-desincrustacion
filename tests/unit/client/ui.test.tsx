import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { Field } from "../../../src/client/ui/Field.tsx";
import { Indicator } from "../../../src/client/ui/Indicator.tsx";
import { OrderStateBadge } from "../../../src/client/ui/OrderStateBadge.tsx";
import { RoundBadge } from "../../../src/client/ui/RoundBadge.tsx";
import { CountUp, ProgressRing } from "../../../src/client/ui/motion.tsx";
import { Segmented } from "../../../src/client/ui/Segmented.tsx";

describe("Movimiento (ADR 0030)", () => {
	it("la cifra animada entrega de una vez el valor final al lector de pantalla", () => {
		const { container } = render(<CountUp value={1840} />);
		expect(container.querySelector("data")).toHaveAttribute("value", "1840");
		expect(container.querySelector(".sr-only")).toHaveTextContent("1.840");
	});

	it("el anillo tiene texto alternativo y no dibuja avance en cero", () => {
		const { container } = render(<ProgressRing value={0} label="0 realizadas de 12" />);
		expect(screen.getByRole("img", { name: "0 realizadas de 12" })).toBeInTheDocument();
		expect(container.querySelectorAll("circle")).toHaveLength(1);
	});
});

describe("Estado de la ronda", () => {
	it("dice con texto qué falta", () => {
		const { rerender } = render(<RoundBadge round="none" signatures={0} />);
		expect(screen.getByText("Ronda sin llenar")).toBeInTheDocument();
		rerender(<RoundBadge round="draft" signatures={0} />);
		expect(screen.getByText("Ronda sin firmar")).toBeInTheDocument();
		rerender(<RoundBadge round="draft" signatures={1} />);
		expect(screen.getByText("Ronda con 1 de 3 firmas")).toBeInTheDocument();
		rerender(<RoundBadge round="review" signatures={2} />);
		expect(screen.getByText("Ronda por revisar")).toBeInTheDocument();
		rerender(<RoundBadge round="signed" signatures={3} />);
		expect(screen.getByText("Ronda firmada")).toBeInTheDocument();
	});
});

describe("Indicador", () => {
	it("dice si la variación mejora aunque la cifra baje", () => {
		render(
			<Indicator
				label="Superficies que fallan"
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
	it("la contraseña empieza oculta y se puede ver u ocultar", () => {
		render(<Field label="Contraseña" type="password" />);
		const input = screen.getByLabelText("Contraseña", { exact: true });
		expect(input).toHaveAttribute("type", "password");
		fireEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
		expect(input).toHaveAttribute("type", "text");
		fireEvent.click(screen.getByRole("button", { name: "Ocultar contraseña" }));
		expect(input).toHaveAttribute("type", "password");
	});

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
		render(<OrderStateBadge status="done" />);
		expect(screen.getByText("Realizada")).toBeInTheDocument();
	});
});
