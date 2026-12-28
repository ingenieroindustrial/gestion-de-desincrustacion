import { beforeAll, describe, expect, it } from "vite-plus/test";
import { Client, createUser } from "./helpers.ts";

/**
 * Fase 5 · revisión de seguridad. Matriz de autorización: cada rol contra cada grupo
 * de la API, validado en el servidor (CLAUDE.md). Si un rol pierde o gana acceso por
 * error, esta prueba lo dice antes que un usuario.
 */

const ROLES = [
	"admin",
	"coordinator",
	"operator",
	"biomedical",
	"receiver",
	"quality",
	"management",
	"requester",
] as const;
type Role = (typeof ROLES)[number];

/** Ruta GET representativa de cada grupo y los roles que pueden usarla. */
const ALL: Role[] = ["coordinator", "biomedical", "quality", "management", "admin"];
const OPERATE: Role[] = ["coordinator", "biomedical", "admin"];
const MATRIX: { path: string; allowed: Role[] }[] = [
	{ path: "/admin/users", allowed: ["admin"] },
	{ path: "/admin/config/settings", allowed: ["admin"] },
	{ path: "/admin/signature-policies", allowed: ["admin"] },
	{ path: "/legal", allowed: [...ROLES] },
	{ path: "/dashboard", allowed: ALL },
	{ path: "/reports/monthly", allowed: ["admin"] },
	{ path: "/orders/no-existe", allowed: ALL },
	{ path: "/rounds/no-existe", allowed: ALL },
	{ path: "/rounds/report", allowed: ALL },
	{ path: "/signers", allowed: OPERATE },
	{ path: "/work-orders", allowed: [...OPERATE, "quality"] },
	{ path: "/work-orders/summary", allowed: [...OPERATE, "quality"] },
	{ path: "/schedule-batches", allowed: [...OPERATE, "quality"] },
	{ path: "/cycles/context", allowed: OPERATE },
	{ path: "/cycles/progress", allowed: [...OPERATE, "quality", "management"] },
];

const PASSWORD = "Clave-Matriz-2026";
const clients = new Map<Role, Client>();

beforeAll(async () => {
	for (const role of ROLES) {
		await createUser({ username: `matriz.${role}`, password: PASSWORD, roles: [role] });
		const client = new Client();
		const response = await client.login(`matriz.${role}`, PASSWORD);
		expect(response.status, `ingreso de ${role}`).toBe(200);
		clients.set(role, client);
	}
});

describe("matriz de autorización por rol", () => {
	for (const { path, allowed } of MATRIX) {
		it(`GET ${path}: solo ${allowed.join(", ")}`, async () => {
			const outcome: Record<string, number> = {};
			for (const role of ROLES) {
				const response = await clients.get(role)!.request("GET", `/api/v1${path}`);
				outcome[role] = response.status;
			}
			for (const role of ROLES) {
				if (allowed.includes(role))
					expect([401, 403], `${role} debería entrar a ${path}`).not.toContain(outcome[role]);
				else expect(outcome[role], `${role} no debería entrar a ${path}`).toBe(403);
			}
		});
	}

	it("solo Líder, Biomédica y Administración escriben órdenes y rondas", async () => {
		for (const role of ROLES)
			for (const path of [
				"/work-orders/no-existe/done",
				"/work-orders/no-existe/pending",
				"/work-orders/no-existe/cancel",
				"/rounds/no-existe",
				"/rounds/no-existe/signatures",
				"/rounds/no-existe/addenda",
				"/cycles",
				"/schedule-batches/no-existe/undo",
			]) {
				const { status } = await clients.get(role)!.request("POST", `/api/v1${path}`, {});
				if (OPERATE.includes(role)) expect([401, 403], `${role} ${path}`).not.toContain(status);
				else expect(status, `${role} ${path}`).toBe(403);
			}
	});

	it("solo Administración cambia las firmas registradas y los equipos por área", async () => {
		for (const role of ROLES)
			for (const path of [
				"/signers",
				"/signers/import",
				"/signers/no-existe/archive",
				"/catalog/equipment-groups",
				"/catalog/equipment-groups/import",
			]) {
				const { status } = await clients.get(role)!.request("POST", `/api/v1${path}`, {});
				if (role === "admin") expect([401, 403], `${role} ${path}`).not.toContain(status);
				else expect(status, `${role} ${path}`).toBe(403);
			}
	});

	it("sin sesión, toda la API privada responde 401 en problem+json", async () => {
		const anonymous = new Client();
		for (const { path } of MATRIX) {
			const response = await anonymous.request("GET", `/api/v1${path}`);
			expect(response.status, path).toBe(401);
			expect(response.headers.get("content-type")).toContain("application/problem+json");
		}
	});
});

describe("límite de intentos de ingreso por IP", () => {
	it("frena a quien prueba muchas cuentas desde la misma IP, sin afectar otras IP", async () => {
		const attempt = (ip: string, n: number) =>
			new Client().request(
				"POST",
				"/api/v1/auth/login",
				{ username: `no.existe.${n}`, password: "x" },
				{ headers: { "cf-connecting-ip": ip } },
			);
		const statuses: number[] = [];
		for (let n = 0; n < 25; n++) statuses.push((await attempt("203.0.113.7", n)).status);
		expect(statuses.slice(0, 20).every((s) => s === 401)).toBe(true);
		expect(statuses.slice(20)).toContain(429);

		const blocked = await attempt("203.0.113.7", 99);
		expect(blocked.status).toBe(429);
		expect(((await blocked.json()) as { code: string }).code).toBe("too_many_login_attempts");
		expect((await attempt("198.51.100.4", 0)).status).toBe(401);
	});
});
