import { encode } from "uqr";
import { qrPath } from "../../shared/asset-qr.ts";
import { formatDateTime, formatIsoDay, formatRlu } from "../../shared/format.ts";
import { sha256Hex } from "../../shared/handover/canonical.ts";
import type { HandoverPayload } from "../../shared/handover/payload.ts";
import { WORK_ORDER_KIND_LABELS } from "../../shared/schemas/scheduling.ts";
import { lastAttemptReadings, type OrderSummary } from "./summary.ts";

/**
 * Acta de entrega en PDF (ADR 0023). El HTML usa el sistema de diseño de la app
 * (tinta azul marino sobre blanco frío, Atkinson Hyperlegible) y Browser Run lo
 * convierte a PDF. Nada aquí gasta CPU del navegador del Worker.
 */

const BAND_LABEL = { pass: "Conforme", caution: "Precaución", fail: "No conforme" } as const;
const KIND_LABEL: Record<string, string> = WORK_ORDER_KIND_LABELS;

export function verificationUrl(origin: string, code: string): string {
	return `${origin}/verificar/${code}`;
}

const esc = (value: string | number | null | undefined) =>
	String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

function qrSvg(value: string): string {
	const { data, size } = encode(value, { ecc: "M", border: 2 });
	return `<svg viewBox="0 0 ${size} ${size}" width="112" height="112" shape-rendering="crispEdges" role="img" aria-label="Código QR de verificación"><rect width="${size}" height="${size}" fill="#fff"/><path d="${qrPath(data)}" fill="#000"/></svg>`;
}

export interface CertificateInput {
	origin: string;
	code: string;
	summary: OrderSummary;
	payload: HandoverPayload;
	payloadSha256: string;
	signatureSvg: string;
	policyTitle: string;
}

export function certificateHtml(input: CertificateInput): string {
	const { summary, payload, code, origin } = input;
	const h = summary.head;
	const readings = lastAttemptReadings(summary.readings);
	const r = payload.receiver;
	const url = verificationUrl(origin, code);
	const row = (label: string, value: string) => `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
	return `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><title>Acta ${esc(h.code)}</title>
<style>
@font-face{font-family:"Atkinson";src:url("${origin}/fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2") format("woff2");font-weight:200 800}
@font-face{font-family:"AtkinsonMono";src:url("${origin}/fonts/atkinson-hyperlegible-mono-latin-wght-normal.woff2") format("woff2");font-weight:200 800}
@page{size:A4;margin:16mm 14mm 18mm}
*{box-sizing:border-box}
body{margin:0;font-family:"Atkinson",system-ui,sans-serif;color:#0F2340;font-size:10pt;line-height:1.4;font-variant-numeric:tabular-nums}
.mono{font-family:"AtkinsonMono",ui-monospace,monospace}
header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #21529C;padding-bottom:10px;margin-bottom:14px}
.brand{font-weight:700;color:#21529C;font-size:11pt;letter-spacing:.02em}
h1{font-size:18pt;margin:4px 0 2px;line-height:1.15}
.sub{color:#4D5A6C}
.eyebrow{font-size:8pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#4D5A6C;margin:16px 0 6px;border-bottom:1px solid #0F2340;padding-bottom:3px}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;vertical-align:top;padding:4px 6px 4px 0;border-bottom:1px solid #D3DBE6}
.kv th{width:34%;font-weight:600;color:#4D5A6C}
.grid th{font-size:8pt;font-weight:700;color:#4D5A6C;text-transform:uppercase;letter-spacing:.04em}
.num{text-align:right}
.band{font-weight:700}
.pass{color:#17714A}.caution{color:#8A5700}.fail{color:#C23A1A}
.sign{display:flex;gap:16px;align-items:flex-end;margin-top:6px}
.sign .pad{border:1px solid #D3DBE6;border-radius:4px;width:280px;height:110px;display:flex;align-items:center;justify-content:center;background:#fff}
.sign .pad svg{max-width:100%;max-height:100%}
.verify{display:flex;gap:14px;align-items:center;margin-top:14px;padding:10px;border:1px solid #D3DBE6;border-radius:8px;background:#EDF1F6;break-inside:avoid}
.hash{word-break:break-all;font-size:8pt}
.example{color:#8A5700;font-weight:700}
footer{margin-top:16px;color:#4D5A6C;font-size:8pt}
</style></head><body>
<header><div><div class="brand">Medical · Gestión de Desincrustación</div>
<h1>Acta de entrega de desincrustación</h1>
<div class="sub">${esc(h.assetName)} · <span class="mono">${esc(h.assetCode)}</span> · OD <span class="mono">${esc(h.code)}</span></div></div>
<div class="sub" style="text-align:right">Firmada<br><strong>${esc(formatDateTime(payload.signedAt))}</strong></div></header>

<div class="eyebrow">Orden y activo</div>
<table class="kv">
${row("Sede · piso · servicio", `${esc(h.site)} · ${esc(h.floor)} · ${esc(h.unit)}`)}
${row("Tipo de desincrustación", esc(KIND_LABEL[h.kind] ?? h.kind))}
${row("Fecha programada", esc(formatIsoDay(h.scheduledDate)))}
${row("Intentos de luminometría", `${payload.workOrder.attempts} (reprocesos: ${payload.workOrder.reworkCount})`)}
${summary.execution ? row("Ejecución registrada", `${esc(formatDateTime(summary.execution.capturedAt))} por ${esc(summary.execution.executedBy)} (Biomédica)`) : ""}
${summary.execution?.notes ? row("Observaciones", esc(summary.execution.notes)) : ""}
</table>

${
	summary.equipment.length
		? `<div class="eyebrow">Estado de los equipos</div><table class="grid"><tr><th>Equipo</th><th>Estado físico</th><th>Estado funcional</th><th>Reporte</th></tr>${summary.equipment
				.map(
					(e) =>
						`<tr><td>${esc(e.name)} <span class="mono">${esc(e.assetCode)}</span></td><td>${esc(e.physicalState)}</td><td>${esc(e.functionalState)}</td><td class="mono">${esc(e.maintenanceReport ?? "—")}</td></tr>`,
				)
				.join("")}</table>`
		: ""
}

<div class="eyebrow">Luminometría ATP · intento ${readings[0]?.attempt ?? "—"}</div>
<table class="grid"><tr><th>Punto de control</th><th class="num">Lectura</th><th class="num">Límite</th><th>Resultado</th></tr>
${readings
	.map(
		(x) =>
			`<tr><td>${esc(x.checkpoint)}</td><td class="num mono">${esc(formatRlu(x.rlu))}</td><td class="num mono">≤ ${esc(formatRlu(x.passMax))}</td><td class="band ${x.band}">${BAND_LABEL[x.band]}</td></tr>`,
	)
	.join("")}
</table>
<p class="sub">Luminómetro <span class="mono">${esc(readings[0]?.luminometer ?? "—")}</span> · lote de hisopos <span class="mono">${esc(readings[0]?.swabLot ?? "—")}</span> · bandas versión ${esc(readings[0]?.thresholdVersion ?? "—")} · midió ${esc(readings[0]?.measuredBy ?? "—")}</p>
${
	summary.acceptance
		? `<div class="eyebrow">No conformidad aceptada por Coordinación</div><p>${esc(summary.acceptance.justification)}<br><span class="sub">${esc(summary.acceptance.acceptedBy)} · ${esc(formatDateTime(summary.acceptance.acceptedAt))}</span></p>`
		: ""
}

<div class="eyebrow">Recibe</div>
<table class="kv">
${row("Nombre", esc(r.fullName))}
${r.documentType ? row("Documento", `${esc(r.documentType)} <span class="mono">${esc(r.documentNumber)}</span>`) : ""}
${r.jobTitle ? row("Cargo", esc(r.jobTitle)) : ""}
${r.unitName ? row("Servicio", esc(r.unitName)) : ""}
${row("Identificación", r.kind === "user" ? "Usuario del sistema con PIN personal" : "Persona externa con documento")}
${row("Presentó la entrega", esc(payload.presentedBy))}
</table>
<div class="sign"><div class="pad">${input.signatureSvg}</div>
<div class="sub">Firma manuscrita electrónica<br>${esc(input.policyTitle)} · versión ${payload.policyVersion}<br>Ley 527 de 1999 y Decreto 2364 de 2012</div></div>

<div class="verify">${qrSvg(url)}
<div><strong>Verifique este acta</strong><br>Escanee el código o abra <span class="mono">${esc(url)}</span><br>
Código <strong class="mono">${esc(code)}</strong><br><span class="hash mono">SHA-256 ${esc(input.payloadSha256)}</span></div></div>
<footer>Las correcciones posteriores se registran como adendas y no modifican este acta. No contiene datos de pacientes.</footer>
</body></html>`;
}

/** Busca la entrega y genera o regenera el PDF. Devuelve el estado final. */
export async function generateCertificate(
	env: Pick<Env, "DB" | "FILES"> & { BROWSER?: Env["BROWSER"] },
	certificateId: string,
	origin: string,
): Promise<"ready" | "pending"> {
	const db = env.DB;
	const cert = await db
		.prepare(
			`SELECT c.id, c.status, c.verification_code AS code, c.work_order_id AS workOrderId,
			h.payload_json AS payloadJson, h.payload_sha256 AS payloadSha256, h.signature_svg_key AS svgKey,
			h.policy_version AS policyVersion
			FROM handover_certificates c JOIN handovers h ON h.id = c.handover_id WHERE c.id = ?`,
		)
		.bind(certificateId)
		.first<{
			id: string;
			status: string;
			code: string;
			workOrderId: string;
			payloadJson: string;
			payloadSha256: string;
			svgKey: string;
			policyVersion: number;
		}>();
	if (!cert) return "pending";
	if (cert.status === "ready") return "ready";
	const fail = async (error: string) => {
		await db
			.prepare(
				"UPDATE handover_certificates SET attempts = attempts + 1, last_error = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
			)
			.bind(error.slice(0, 300), cert.id)
			.run();
		return "pending" as const;
	};
	if (!env.BROWSER) return fail("browser_unavailable");
	try {
		const { loadHead, loadSummary } = await import("./summary.ts");
		const head = await loadHead(db, cert.workOrderId);
		const [summary, svg, policy] = await Promise.all([
			loadSummary(db, head),
			env.FILES.get(cert.svgKey).then((o) => o?.text() ?? ""),
			db
				.prepare("SELECT title FROM signature_policies WHERE version = ?")
				.bind(cert.policyVersion)
				.first<{ title: string }>(),
		]);
		const html = certificateHtml({
			origin,
			code: cert.code,
			summary,
			payload: JSON.parse(cert.payloadJson) as HandoverPayload,
			payloadSha256: cert.payloadSha256,
			signatureSvg: svg,
			policyTitle: policy?.title ?? "Política de firma electrónica",
		});
		const response = await env.BROWSER.quickAction("pdf", {
			html,
			pdfOptions: { format: "a4", printBackground: true, preferCSSPageSize: true },
		});
		if (!response.ok) return fail(`browser_${response.status}`);
		const pdf = await response.arrayBuffer();
		const key = `certificate-${cert.workOrderId}-${cert.id}.pdf`;
		const hash = await sha256Hex(pdf);
		await env.FILES.put(key, pdf, {
			httpMetadata: { contentType: "application/pdf" },
			sha256: hash,
		});
		await db
			.prepare(
				`UPDATE handover_certificates SET status = 'ready', pdf_key = ?, pdf_sha256 = ?, attempts = attempts + 1,
				last_error = NULL, generated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
				updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'pending'`,
			)
			.bind(key, hash, cert.id)
			.run();
		return "ready";
	} catch (error) {
		return fail(error instanceof Error ? error.message : "pdf_error");
	}
}
