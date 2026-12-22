import { Hono } from "hono";
import { uuidv7 } from "../../shared/ids.ts";
import { DEFAULT_ACCEPTANCE_TEXT, signaturePolicySchema } from "../../shared/signature/schemas.ts";
import { audit } from "../audit.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { readJson } from "../http/problem.ts";

/** Política interna de firma electrónica, versionada (ADR 0023 y 0029). */
interface PolicyRow {
	id: string;
	version: number;
	title: string;
	body: string;
	acceptanceText: string;
	isExample: number;
	publishedAt: string;
}

export async function currentPolicy(db: D1Database): Promise<PolicyRow | null> {
	return db
		.prepare(
			`SELECT id, version, title, body, acceptance_text AS acceptanceText, is_example AS isExample,
			published_at AS publishedAt FROM signature_policies ORDER BY version DESC LIMIT 1`,
		)
		.first<PolicyRow>();
}

const policyJson = (p: PolicyRow) => ({
	version: p.version,
	title: p.title,
	body: p.body,
	acceptanceText: p.acceptanceText || DEFAULT_ACCEPTANCE_TEXT,
	isExample: p.isExample === 1,
	publishedAt: p.publishedAt,
});

/** Política de firma vigente para el aviso legal: la lee cualquier usuario con sesión. */
export const legalRoutes = new Hono<AppEnv>().use(requireAuth).get("/", async (c) => {
	const policy = await currentPolicy(c.env.DB);
	return c.json({ policy: policy && policyJson(policy) });
});

export const signaturePolicyRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole("admin"))
	.get("/", async (c) => {
		const { results } = await c.env.DB.prepare(
			`SELECT p.id, p.version, p.title, p.body, p.acceptance_text AS acceptanceText, p.is_example AS isExample,
			p.published_at AS publishedAt, us.full_name AS publishedBy
			FROM signature_policies p LEFT JOIN users us ON us.id = p.published_by ORDER BY p.version DESC`,
		).all<PolicyRow & { publishedBy: string | null }>();
		return c.json({
			policies: results.map((p) => ({ ...policyJson(p), publishedBy: p.publishedBy })),
		});
	})
	.post("/", async (c) => {
		const body = await readJson(c, signaturePolicySchema);
		const db = c.env.DB;
		const user = c.get("user");
		const current = await currentPolicy(db);
		const version = (current?.version ?? 0) + 1;
		const publishedAt = new Date().toISOString();
		await db
			.prepare(
				`INSERT INTO signature_policies (id, version, title, body, acceptance_text, is_example, published_by, published_at, created_by)
				VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
			)
			.bind(
				uuidv7(),
				version,
				body.title,
				body.body,
				body.acceptanceText,
				user.id,
				publishedAt,
				user.id,
			)
			.run();
		await audit(c, {
			action: "signature_policy.published",
			entity: "signature_policy",
			entityId: String(version),
		});
		return c.json({ version, publishedAt }, 201);
	});
