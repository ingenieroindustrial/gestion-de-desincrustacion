import { describe, expect, it } from "vite-plus/test";
import { canonicalJson, sha256Hex } from "../../../src/shared/handover/canonical.ts";
import { hashPayload, type HandoverPayload } from "../../../src/shared/handover/payload.ts";
import {
	addendumSchema,
	receiverSchema,
	rejectHandoverSchema,
	setPinSchema,
	signaturePolicySchema,
	signHandoverSchema,
	weakPin,
} from "../../../src/shared/handover/schemas.ts";
import {
	afterPinFailure,
	HANDOVER_DEFAULTS,
	pinLocked,
	readHandoverSettings,
} from "../../../src/shared/handover/settings.ts";
import {
	formatVerificationCode,
	newVerificationCode,
	normalizeVerificationCode,
	VERIFICATION_ALPHABET,
} from "../../../src/shared/handover/verification.ts";

describe("JSON canónico", () => {
	it("ordena las claves, omite undefined y no depende del orden de armado", () => {
		const a = canonicalJson({ b: 1, a: { d: [3, { y: 2, x: 1 }], c: "ñ" }, z: undefined });
		const b = canonicalJson({ a: { c: "ñ", d: [3, { x: 1, y: 2 }] }, b: 1 });
		expect(a).toBe(b);
		expect(a).toBe('{"a":{"c":"ñ","d":[3,{"x":1,"y":2}]},"b":1}');
		expect(canonicalJson([undefined, null, true])).toBe("[null,null,true]");
		expect(canonicalJson(undefined)).toBe("null");
		expect(() => canonicalJson({ n: Number.NaN })).toThrow();
	});

	it("calcula SHA-256 conocidos", async () => {
		expect(await sha256Hex("abc")).toBe(
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		);
		expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(await sha256Hex("abc"));
	});

	it("el hash del contenido firmado cambia si cambia cualquier dato", async () => {
		const payload = {
			schema: 1,
			workOrder: { id: "1", code: "DES-1" },
			receiver: { fullName: "A" },
		} as unknown as HandoverPayload;
		const first = await hashPayload(payload);
		expect(first.sha256).toBe(await sha256Hex(first.json));
		const changed = await hashPayload({
			...payload,
			receiver: { ...payload.receiver, fullName: "B" },
		});
		expect(changed.sha256).not.toBe(first.sha256);
	});
});

describe("código de verificación", () => {
	it("tiene 12 caracteres del alfabeto en grupos de 4", () => {
		const code = newVerificationCode();
		expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
		for (const ch of code.replaceAll("-", "")) expect(VERIFICATION_ALPHABET).toContain(ch);
		const fixed = newVerificationCode((b) => b.fill(31));
		expect(fixed).toBe("ZZZZ-ZZZZ-ZZZZ");
	});

	it("normaliza lo que se escribe a mano y descarta lo inválido", () => {
		expect(normalizeVerificationCode("abcd efgh jk0m")).toBe("ABCD-EFGH-JK0M");
		expect(normalizeVerificationCode("o1lI-2345-6789")).toBe("0111-2345-6789");
		expect(normalizeVerificationCode("ABC")).toBeNull();
		expect(normalizeVerificationCode("ABCD-EFGH-JKU!")).toBeNull();
		expect(formatVerificationCode("ABCDEFGH")).toBe("ABCD-EFGH");
		expect(formatVerificationCode("")).toBe("");
	});
});

describe("configuración y bloqueo del PIN", () => {
	it("usa la versión más alta y los valores por defecto si faltan o no son válidos", () => {
		expect(readHandoverSettings([])).toEqual(HANDOVER_DEFAULTS);
		const settings = readHandoverSettings([
			{ key: "handover.rejection_counts_as_rework", valueJson: '{"value":true}', version: 1 },
			{ key: "handover.rejection_counts_as_rework", valueJson: '{"value":false}', version: 2 },
			{ key: "handover.pin_max_failures", valueJson: '{"value":3}', version: 1 },
			{ key: "handover.pin_lockout_minutes", valueJson: '{"value":-1}', version: 1 },
			{ key: "handover.geolocation", valueJson: "no es json", version: 1 },
		]);
		expect(settings).toEqual({
			rejectionCountsAsRework: false,
			geolocation: false,
			pinMaxFailures: 3,
			pinLockoutMinutes: 15,
		});
	});

	it("bloquea al llegar al máximo de intentos", () => {
		const now = new Date("2026-12-17T12:00:00Z");
		const limits = { pinMaxFailures: 3, pinLockoutMinutes: 15 };
		expect(afterPinFailure(0, limits, now)).toEqual({ failures: 1, lockedUntil: null });
		const locked = afterPinFailure(2, limits, now);
		expect(locked).toEqual({ failures: 0, lockedUntil: "2026-12-17T12:15:00.000Z" });
		expect(pinLocked(locked.lockedUntil, now)).toBe(true);
		expect(pinLocked(locked.lockedUntil, new Date("2026-12-17T12:16:00Z"))).toBe(false);
		expect(pinLocked(null, now)).toBe(false);
	});
});

describe("esquemas de la entrega", () => {
	it("rechaza PIN obvios", () => {
		expect(weakPin("1111")).toBe(true);
		expect(weakPin("123456")).toBe(true);
		expect(weakPin("654321")).toBe(true);
		expect(weakPin("482915")).toBe(false);
		expect(weakPin("1357")).toBe(false);
		expect(setPinSchema.safeParse({ currentPassword: "x", pin: "1234" }).success).toBe(false);
		expect(setPinSchema.safeParse({ currentPassword: "x", pin: "12a4" }).success).toBe(false);
		expect(setPinSchema.safeParse({ currentPassword: "x", pin: "4829" }).success).toBe(true);
	});

	it("valida al receptor externo y al usuario con PIN", () => {
		expect(receiverSchema.safeParse({ kind: "user", userId: "u1", pin: "4829" }).success).toBe(
			true,
		);
		const external = {
			kind: "external",
			fullName: "María Ruiz",
			documentType: "CC",
			documentNumber: "52123456",
			jobTitle: "Enfermera",
			unitName: "UCI",
		};
		expect(receiverSchema.safeParse(external).success).toBe(true);
		expect(receiverSchema.safeParse({ ...external, documentType: "XX" }).success).toBe(false);
		expect(receiverSchema.safeParse({ ...external, documentNumber: "52.123" }).success).toBe(false);
	});

	it("exige la aceptación y una firma SVG sin scripts", () => {
		const base = {
			receiver: { kind: "user", userId: "u1", pin: "4829" },
			accepted: true,
			policyVersion: 1,
			signatureSvg: '<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>',
			signaturePngBase64: "iVBORw0KGgo=",
		};
		expect(signHandoverSchema.safeParse(base).success).toBe(true);
		expect(signHandoverSchema.safeParse({ ...base, accepted: false }).success).toBe(false);
		expect(
			signHandoverSchema.safeParse({ ...base, signatureSvg: "<svg><script>x</script></svg>" })
				.success,
		).toBe(false);
		expect(
			signHandoverSchema.safeParse({ ...base, signatureSvg: '<svg><a href="x"/></svg>' }).success,
		).toBe(false);
		expect(signHandoverSchema.safeParse({ ...base, signatureSvg: "<div/>" }).success).toBe(false);
		expect(
			signHandoverSchema.safeParse({ ...base, signaturePngBase64: "no base64!" }).success,
		).toBe(false);
	});

	it("valida rechazo, adenda y política", () => {
		expect(rejectHandoverSchema.safeParse({ reason: "corto" }).success).toBe(false);
		expect(rejectHandoverSchema.safeParse({ reason: "Quedan residuos visibles." }).success).toBe(
			true,
		);
		expect(addendumSchema.safeParse({ reason: "Cargo", body: "Corrige el cargo." }).success).toBe(
			true,
		);
		expect(addendumSchema.safeParse({ reason: "C", body: "x" }).success).toBe(false);
		expect(
			signaturePolicySchema.safeParse({ title: "Política", body: "corto", acceptanceText: "x" })
				.success,
		).toBe(false);
	});
});
