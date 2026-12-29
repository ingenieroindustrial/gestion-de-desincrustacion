import { describe, expect, it } from "vite-plus/test";
import {
	addendumSchema,
	canonicalJson,
	clearSignaturesSchema,
	equipmentStateLabel,
	isFutureCapture,
	isIdempotencyKey,
	readingMeets,
	readingsStatus,
	type RoundContent,
	roundContentSchema,
	roundGaps,
	roundMissing,
	roundHashInput,
	roundSaveSchema,
	roundSignSchema,
	sha256Hex,
	signaturePolicySchema,
	suggestMeets,
} from "../../../src/shared/index.ts";

const content: RoundContent = {
	roundDate: "2027-01-15",
	startTime: "08:00",
	endTime: "08:45",
	specificLocation: "Cubículo 101",
	equipment: [
		{
			name: "Monitor",
			serial: "MN-1",
			physicalState: "ok",
			functionalState: "fail",
			reportNumber: "R-20",
			notes: null,
		},
	],
	otherNotes: null,
	readings: [
		{
			surface: "Baranda",
			rlu: 80,
			meets: true,
			retestRlu: null,
			retestMeets: null,
			thirdRlu: null,
			thirdMeets: null,
			notes: null,
		},
	],
	batteryConnected: true,
	batteryReason: null,
};

describe("contenido de la ronda (ADR 0029)", () => {
	it("normaliza los textos vacíos y rechaza lo que falta", () => {
		const parsed = roundContentSchema.parse({
			...content,
			otherNotes: "  ",
			equipment: [{ name: " Monitor ", physicalState: "ok", functionalState: "na" }],
		});
		expect(parsed.otherNotes).toBeNull();
		expect(parsed.equipment[0]).toMatchObject({ name: "Monitor", serial: null, notes: null });
		expect(roundContentSchema.safeParse({ ...content, specificLocation: " " }).success).toBe(true);
		expect(roundContentSchema.safeParse({ ...content, equipment: [{ name: "" }] }).success).toBe(
			false,
		);
	});

	it("guarda la luminometría sin revisar los equipos, pero no deja firmar así", () => {
		const parsed = roundContentSchema.parse({ ...content, equipment: [{ name: "Monitor" }] });
		expect(parsed.equipment[0]).toMatchObject({ physicalState: null, functionalState: null });
		expect(roundGaps(parsed)).toEqual(["el estado físico y funcional de Monitor"]);
		const half = { name: "Cama", physicalState: "ok" as const, functionalState: null };
		expect(roundMissing({ ...content, equipment: [half] })).toEqual([
			{ field: "equipment.0.functionalState", text: "el estado funcional de Cama" },
		]);
		const many = ["A", "B", "C", "D"].map((name) => ({ ...half, name }));
		expect(roundGaps({ ...content, equipment: many })).toEqual([
			"el estado funcional de A",
			"el estado funcional de B",
			"el estado de 2 equipos más",
		]);
		expect(equipmentStateLabel(null)).toBe("—");
		expect(equipmentStateLabel("ok")).toBe("OK");
	});

	it("resume la luminometría: sin medir, cumple o no cumple", () => {
		const ok = { meets: true, retestMeets: null };
		expect(readingsStatus([])).toBe("none");
		expect(readingsStatus([ok, { meets: false, retestMeets: true }])).toBe("ok");
		expect(readingsStatus([ok, { meets: false, retestMeets: null }])).toBe("fail");
	});

	it("solo admite segunda medición, con su resultado, si la primera no cumplió", () => {
		const reading = { surface: "Baranda", rlu: 900, meets: false };
		const parse = (patch: object) =>
			roundContentSchema.safeParse({ ...content, readings: [{ ...reading, ...patch }] });
		expect(parse({}).success).toBe(true);
		expect(parse({ retestRlu: 40, retestMeets: true }).success).toBe(true);
		expect(parse({ retestRlu: 40 }).error?.issues[0]?.path).toEqual(["readings", 0, "retestMeets"]);
		expect(parse({ meets: true, retestRlu: 40, retestMeets: true }).success).toBe(false);
		const second = { retestRlu: 90, retestMeets: false };
		expect(parse({ ...second, thirdRlu: 30, thirdMeets: true }).success).toBe(true);
		expect(parse({ ...second, thirdRlu: 30 }).success).toBe(false);
		expect(
			parse({ retestRlu: 40, retestMeets: true, thirdRlu: 30, thirdMeets: true }).success,
		).toBe(false);
		expect(parse({ rlu: -1 }).success).toBe(false);
		expect(parse({ rlu: 10.5 }).success).toBe(false);
	});

	it("la superficie cumple si pasó la primera o la segunda medición", () => {
		expect(readingMeets({ meets: true, retestMeets: null })).toBe(true);
		expect(readingMeets({ meets: false, retestMeets: true })).toBe(true);
		expect(readingMeets({ meets: false, retestMeets: false })).toBe(false);
		expect(readingMeets({ meets: false, retestMeets: false, thirdMeets: true })).toBe(true);
		expect(readingMeets({ meets: false, retestMeets: null })).toBe(false);
	});

	it("sugiere el resultado solo cuando hay un límite configurado", () => {
		expect(suggestMeets(100, null)).toBeNull();
		expect(suggestMeets(100, 100)).toBe(true);
		expect(suggestMeets(101, 100)).toBe(false);
	});

	it("dice qué falta para firmar", () => {
		expect(roundGaps(content)).toEqual([]);
		expect(
			roundGaps({ ...content, startTime: null, endTime: null, batteryConnected: null }),
		).toHaveLength(3);
		expect(roundGaps({ ...content, endTime: "07:00" })).toEqual([
			"una hora final posterior a la de inicio",
		]);
		expect(roundGaps({ ...content, batteryConnected: false })).toEqual([
			"el motivo por el que no quedaron conectados",
		]);
		expect(roundGaps({ ...content, batteryConnected: false, batteryReason: "Sin toma" })).toEqual(
			[],
		);
	});

	it("guarda la hora del teléfono y si marca la orden como realizada", () => {
		const parsed = roundSaveSchema.parse({ ...content, capturedAt: "2027-01-15T13:50:00.000Z" });
		expect(parsed.markDone).toBe(false);
		expect(roundSaveSchema.safeParse(content).success).toBe(false);
	});
});

describe("huella de la ronda", () => {
	it("no depende del orden de las claves ni de campos ajenos al formato", async () => {
		const a = canonicalJson(roundHashInput("DES-1", content));
		// Lo firmado antes de permitir la tercera medición conserva su huella.
		expect(a).not.toContain("third");
		const shuffled = Object.fromEntries(
			Object.entries({ ...content, filledBy: "x" }).reverse(),
		) as RoundContent;
		expect(canonicalJson(roundHashInput("DES-1", shuffled))).toBe(a);
		expect(await sha256Hex(a)).toMatch(/^[0-9a-f]{64}$/);
	});

	it("cambia con cualquier dato del formato o con la orden", () => {
		const base = canonicalJson(roundHashInput("DES-1", content));
		expect(canonicalJson(roundHashInput("DES-2", content))).not.toBe(base);
		const readings = content.readings.map((r) => ({ ...r, rlu: r.rlu + 1 }));
		expect(canonicalJson(roundHashInput("DES-1", { ...content, readings }))).not.toBe(base);
	});

	it("el JSON canónico omite undefined y rechaza números no finitos", () => {
		expect(canonicalJson({ b: 1, a: undefined, c: [undefined, "x"] })).toBe(
			'{"b":1,"c":[null,"x"]}',
		);
		expect(() => canonicalJson({ a: Number.NaN })).toThrow(/no finitos/);
	});

	it("calcula SHA-256 conocido", async () => {
		expect(await sha256Hex("")).toBe(
			"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
		);
	});
});

describe("firmas", () => {
	const svg =
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" fill="none"><path d="M1 1L9 9"/></svg>';
	const sign = {
		role: "reviewed",
		fullName: "Andrés Castro",
		signatureSvg: svg,
		contentSha256: "a".repeat(64),
		accepted: true,
		signedAt: "2027-01-15T14:00:00.000Z",
	};

	it("acepta la firma digital de quien entrega, recibe y revisa", () => {
		for (const role of ["delivered", "received", "reviewed"])
			expect(roundSignSchema.safeParse({ ...sign, role }).success).toBe(true);
	});

	it("rechaza firmas sin aceptación, sin trazo o con marcado ajeno al trazo", () => {
		expect(roundSignSchema.safeParse({ ...sign, accepted: false }).success).toBe(false);
		for (const bad of [
			"",
			'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>',
			svg.replace("<path", "<script>alert(1)</script><path"),
			svg.replace("</svg>", "<image href='x'/></svg>"),
		])
			expect(roundSignSchema.safeParse({ ...sign, signatureSvg: bad }).success).toBe(false);
	});

	it("exige motivo para quitar firmas y para una adenda", () => {
		expect(clearSignaturesSchema.safeParse({ reason: "no" }).success).toBe(false);
		expect(addendumSchema.safeParse({ reason: "Serie errada", body: "corta" }).success).toBe(false);
		expect(
			addendumSchema.safeParse({ reason: "Serie errada", body: "La serie correcta es MN-2." })
				.success,
		).toBe(true);
	});

	it("valida la política de firma", () => {
		const policy = {
			title: "Política de firma",
			body: "Texto de la política. ".repeat(5),
			acceptanceText: "Leí el contenido y lo confirmo.",
		};
		expect(signaturePolicySchema.safeParse(policy).success).toBe(true);
		expect(signaturePolicySchema.safeParse({ ...policy, body: "Corto" }).success).toBe(false);
	});
});

describe("registros sin conexión", () => {
	it("tolera cinco minutos de reloj adelantado y acepta registros tardíos", () => {
		const now = "2027-01-15T14:00:00.000Z";
		expect(isFutureCapture("2027-01-15T14:04:00.000Z", now)).toBe(false);
		expect(isFutureCapture("2027-01-15T14:06:00.000Z", now)).toBe(true);
		expect(isFutureCapture("2027-01-14T14:00:00.000Z", now)).toBe(false);
	});

	it("valida la clave de idempotencia", () => {
		expect(isIdempotencyKey("0190aaaa-bbbb")).toBe(true);
		for (const bad of [null, undefined, "corta", "con espacios aquí", "x".repeat(101)])
			expect(isIdempotencyKey(bad)).toBe(false);
	});
});
