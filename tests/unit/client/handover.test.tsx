import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { router } from "../../../src/client/app/router.tsx";
import { queryClient } from "../../../src/client/auth/session.ts";
import { signatureSvg, strokePath } from "../../../src/client/routes/handover/SignaturePad.tsx";

// ADR 0023: entrega al servicio con firma del receptor y verificación pública.
const biomedical = {
	id: "u1",
	username: "andres.castro",
	fullName: "Andrés Castro",
	mustChangePassword: false,
	roles: [{ role: "biomedical", siteId: null, unitId: null }],
};

const policy = {
	version: 1,
	title: "Política de firma electrónica",
	body: "EJEMPLO — validar con el área jurídica. ".repeat(3),
	acceptanceText: "Recibo el área desincrustada a satisfacción.",
	isExample: true,
	publishedAt: null,
};

function handover(status = "pending_handover", overrides: Record<string, unknown> = {}) {
	return {
		order: {
			id: "o1",
			code: "DES-2026-000001",
			status,
			kind: "routine",
			scheduledDate: "2026-12-16",
			attempt: 1,
			reworkCount: 0,
			extraAttempts: 0,
		},
		asset: {
			id: "a1",
			code: "HAB-401",
			name: "Habitación 401",
			class: "room",
			typeName: "Habitación",
			unit: "UCI Adultos",
			floor: "Piso 4",
			site: "Sede Kennedy",
		},
		execution: {
			executedBy: "Andrés Castro",
			capturedAt: "2026-12-16T14:00:00.000Z",
			notes: null,
			scanMethod: "qr",
		},
		equipment: [],
		readings: [
			{
				attempt: 1,
				checkpointId: "c1",
				checkpoint: "Baranda",
				category: "high_touch",
				rlu: 40,
				band: "pass",
				thresholdVersion: 1,
				passMax: 250,
				cautionMax: null,
				luminometer: "CT-1",
				swabLot: "UXL-1",
				measuredBy: "Andrés Castro",
				measuredAt: "2026-12-16T14:30:00.000Z",
			},
		],
		attempts: 1,
		acceptance: null,
		photos: [],
		rejections: [],
		addenda: [],
		receivers: [
			{ id: "r1", fullName: "Paola Ruiz", jobTitle: "Jefe de enfermería", hasPin: true },
			{ id: "r2", fullName: "Juan Pérez", jobTitle: null, hasPin: false },
		],
		policy,
		certificate: null,
		settings: { geolocation: false },
		...overrides,
	};
}

function respond(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
	});
}

let detail: ReturnType<typeof handover>;
let posts: { path: string; body: unknown; key: string | null }[];
let signResponse: () => Response;

beforeEach(() => {
	queryClient.clear();
	posts = [];
	detail = handover();
	signResponse = () =>
		respond(
			{
				status: "closed",
				handoverId: "h1",
				verificationCode: "ABCD-EFGH-JKMN",
				verificationUrl: "http://localhost/verificar/ABCD-EFGH-JKMN",
				payloadSha256: "a".repeat(64),
				signedAt: "2026-12-16T15:00:00.000Z",
				certificateStatus: "pending",
			},
			201,
		);
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			if (url.endsWith("/auth/me")) return respond(biomedical);
			if (url.endsWith("/handover/pending"))
				return respond({
					orders: [
						{
							id: "o1",
							code: "DES-2026-000001",
							scheduledDate: "2026-12-16",
							readySince: "2026-12-16T14:30:00.000Z",
							assetCode: "HAB-401",
							assetName: "Habitación 401",
							assetClass: "room",
							unit: "UCI Adultos",
							floor: "Piso 4",
							site: "Sede Kennedy",
						},
					],
				});
			if (url.includes("/public/verify/"))
				return url.includes("ZZZZ")
					? respond({ title: "No encontrada", status: 404, code: "not_found" }, 404)
					: respond({
							verificationCode: "ABCD-EFGH-JKMN",
							valid: true,
							hashMatches: true,
							payloadSha256: "b".repeat(64),
							workOrderCode: "DES-2026-000001",
							asset: {
								code: "HAB-401",
								name: "Habitación 401",
								unit: "UCI Adultos",
								site: "Sede Kennedy",
							},
							signedAt: "2026-12-16T15:00:00.000Z",
							policyVersion: 1,
							receiverKind: "user",
							certificateReady: true,
							addenda: [],
						});
			if (init?.method === "POST") {
				posts.push({
					path: url.replace("/api/v1", ""),
					body: JSON.parse(init.body as string),
					key: new Headers(init.headers).get("idempotency-key"),
				});
				if (url.endsWith("/sign")) return signResponse();
				return respond({ status: "rework" });
			}
			return respond(detail);
		}),
	);
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderAt(path: string) {
	render(
		<RouterProvider
			router={createRouter({
				routeTree: router.routeTree,
				history: createMemoryHistory({ initialEntries: [path] }),
			})}
		/>,
	);
}

/** jsdom no dibuja: se simula el lienzo y se traza una firma con eventos de puntero. */
function fakeCanvas() {
	const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
		ctx as unknown as CanvasRenderingContext2D,
	);
	vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
		"data:image/png;base64,iVBORw0KGgo=",
	);
	HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
}

function drawSignature(canvas: HTMLElement) {
	fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 10, clientY: 10 });
	for (let x = 20; x <= 120; x += 20)
		fireEvent.pointerMove(canvas, { pointerId: 1, clientX: x, clientY: 10 + (x % 40) });
	fireEvent.pointerUp(canvas, { pointerId: 1 });
}

describe("firma manuscrita", () => {
	it("suaviza el trazo con curvas por puntos medios", () => {
		expect(strokePath([])).toBe("");
		expect(
			strokePath([
				{ x: 0, y: 0, w: 2 },
				{ x: 10, y: 0, w: 2 },
			]),
		).toBe("M0 0L10 0");
		expect(
			strokePath([
				{ x: 0, y: 0, w: 2 },
				{ x: 10, y: 10, w: 2 },
				{ x: 20, y: 0, w: 2 },
			]),
		).toBe("M0 0Q10 10 15 5L20 0");
	});

	it("exporta un SVG sin scripts ni enlaces", () => {
		const svg = signatureSvg(
			[
				[
					{ x: 0, y: 0, w: 2 },
					{ x: 5, y: 5, w: 4 },
				],
				[],
			],
			300.4,
			120,
		);
		expect(svg.startsWith("<svg")).toBe(true);
		expect(svg).toContain('viewBox="0 0 300 120"');
		expect(svg).toContain('stroke-width="3"');
		expect(svg).not.toMatch(/script|href=|on\w+=/i);
	});
});

describe("entrega al servicio", () => {
	it("lista las entregas pendientes", async () => {
		renderAt("/campo/entregas");
		expect(await screen.findByText("Habitación 401")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Habitación 401/ })).toHaveAttribute(
			"href",
			"/entrega/o1",
		);
	});

	it("valida el receptor antes de pasar a la firma", async () => {
		renderAt("/entrega/o1");
		fireEvent.click(await screen.findByRole("button", { name: "Continuar con quien recibe" }));
		expect(screen.getByText(/Sin PIN todavía: Juan Pérez/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Continuar a la firma" }));
		expect(await screen.findAllByRole("alert")).not.toHaveLength(0);
		expect(screen.queryByText(/Firmar y cerrar la orden/)).not.toBeInTheDocument();
	});

	it("firma con PIN, envía SVG y PNG con clave de idempotencia y muestra el código", async () => {
		fakeCanvas();
		renderAt("/entrega/o1");
		fireEvent.click(await screen.findByRole("button", { name: "Continuar con quien recibe" }));
		fireEvent.click(screen.getByRole("radio", { name: /Paola Ruiz/ }));
		fireEvent.change(screen.getByLabelText("PIN del receptor"), { target: { value: "48a19" } });
		fireEvent.click(screen.getByRole("button", { name: "Continuar a la firma" }));

		const sign = await screen.findByRole("button", { name: /Firmar y cerrar la orden/ });
		fireEvent.click(sign);
		expect(screen.getByText("Marque la aceptación antes de firmar.")).toBeInTheDocument();
		expect(screen.getByText("Falta la firma. Firme sobre la línea.")).toBeInTheDocument();
		expect(posts).toHaveLength(0);

		fireEvent.click(screen.getByRole("checkbox", { name: /acepta el texto anterior/ }));
		drawSignature(screen.getByRole("img", { name: /Firma del receptor/ }));
		expect(screen.getByRole("img", { name: /firma registrada/ })).toBeInTheDocument();
		fireEvent.click(sign);

		await waitFor(() => expect(posts).toHaveLength(1));
		expect(posts[0]).toMatchObject({
			path: "/handover/orders/o1/sign",
			body: {
				receiver: { kind: "user", userId: "r1", pin: "4819" },
				accepted: true,
				policyVersion: 1,
				signaturePngBase64: "iVBORw0KGgo=",
			},
		});
		expect((posts[0]?.body as { signatureSvg: string } | undefined)?.signatureSvg).toMatch(/^<svg/);
		expect(posts[0]?.key).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
		expect(await screen.findByText("Entrega firmada y orden cerrada")).toBeInTheDocument();
		expect(screen.getAllByText("ABCD-EFGH-JKMN").length).toBeGreaterThan(0);
	});

	it("muestra el error de PIN del servidor sin perder lo escrito", async () => {
		fakeCanvas();
		signResponse = () =>
			respond(
				{
					title: "PIN incorrecto",
					status: 422,
					code: "validation_failed",
					detail: "Le quedan 4 intentos.",
					errors: [{ path: "receiver.pin", message: "PIN incorrecto. Le quedan 4 intentos." }],
				},
				422,
			);
		renderAt("/entrega/o1");
		fireEvent.click(await screen.findByRole("button", { name: "Continuar con quien recibe" }));
		fireEvent.click(screen.getByRole("radio", { name: /Paola Ruiz/ }));
		fireEvent.change(screen.getByLabelText("PIN del receptor"), { target: { value: "1357" } });
		fireEvent.click(screen.getByRole("button", { name: "Continuar a la firma" }));
		fireEvent.click(await screen.findByRole("checkbox", { name: /acepta el texto anterior/ }));
		drawSignature(screen.getByRole("img", { name: /Firma del receptor/ }));
		fireEvent.click(screen.getByRole("button", { name: /Firmar y cerrar la orden/ }));
		expect(await screen.findByText(/Le quedan 4 intentos/)).toBeInTheDocument();
	});

	it("registra el rechazo con motivo", async () => {
		renderAt("/entrega/o1");
		fireEvent.click(await screen.findByRole("button", { name: "Rechazar la entrega" }));
		const dialog = await screen.findByRole("dialog");
		fireEvent.change(screen.getByLabelText("Motivo del rechazo"), {
			target: { value: "Quedan residuos visibles en la baranda" },
		});
		fireEvent.click(
			Array.from(dialog.querySelectorAll("button")).find(
				(b) => b.textContent === "Rechazar la entrega",
			) as HTMLButtonElement,
		);
		await waitFor(() => expect(posts).toHaveLength(1));
		expect(posts[0]).toMatchObject({
			path: "/handover/orders/o1/reject",
			body: { reason: "Quedan residuos visibles en la baranda", receiverName: null },
		});
	});

	it("muestra el acta de una orden cerrada", async () => {
		detail = handover("closed", {
			certificate: {
				code: "ABCD-EFGH-JKMN",
				status: "ready",
				generatedAt: "2026-12-16T15:01:00.000Z",
				payloadSha256: "c".repeat(64),
				signedAt: "2026-12-16T15:00:00.000Z",
				receiverName: "Paola Ruiz",
				verificationUrl: "http://localhost/verificar/ABCD-EFGH-JKMN",
			},
		});
		renderAt("/entrega/o1");
		expect(await screen.findByRole("heading", { name: "Acta de entrega" })).toBeInTheDocument();
		expect(screen.getByText(/por Paola Ruiz/)).toBeInTheDocument();
		expect(screen.getAllByText("ABCD-EFGH-JKMN").length).toBeGreaterThan(0);
	});
});

describe("verificación pública", () => {
	it("verifica un acta sin sesión ni datos personales", async () => {
		renderAt("/verificar/ABCD-EFGH-JKMN");
		expect(await screen.findByText("Habitación 401", { exact: false })).toBeInTheDocument();
		expect(screen.queryByText(/Paola/)).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Ingresar/ })).not.toBeInTheDocument();
	});

	it("informa cuando el código no existe", async () => {
		renderAt("/verificar/ZZZZZZZZZZZZ");
		expect(await screen.findByText("No encontramos esa acta")).toBeInTheDocument();
	});
});
