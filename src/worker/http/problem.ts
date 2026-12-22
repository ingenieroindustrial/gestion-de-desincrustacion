import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

/** Cuerpo de error RFC 9457 (problem+json) con `code` estable y textos en español. */
export interface Problem {
	type: string;
	title: string;
	status: number;
	code: string;
	detail?: string;
	errors?: Record<string, string[]>;
	requestId?: string;
}

/** Error de la API que se convierte en problem+json. */
export class ApiError extends Error {
	constructor(
		readonly status: ContentfulStatusCode,
		readonly code: string,
		readonly title: string,
		readonly detail?: string,
		readonly errors?: Record<string, string[]>,
	) {
		super(title);
	}
}

export function problemResponse(c: Context, problem: Omit<Problem, "type" | "requestId">) {
	const requestId = c.get("requestId") as string | undefined;
	const body: Problem = { type: "about:blank", ...problem, ...(requestId ? { requestId } : {}) };
	return c.json(body, problem.status as ContentfulStatusCode, {
		"content-type": "application/problem+json",
	});
}

/** Lee y valida el cuerpo JSON; responde 422 con los errores por campo. */
export async function readJson<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
	let raw: unknown;
	try {
		raw = await c.req.json();
	} catch {
		throw new ApiError(
			400,
			"invalid_json",
			"Solicitud inválida",
			"El cuerpo debe ser JSON válido.",
		);
	}
	const result = schema.safeParse(raw);
	if (!result.success) {
		const errors: Record<string, string[]> = {};
		for (const issue of result.error.issues) {
			const key = issue.path.join(".") || "_";
			(errors[key] ??= []).push(issue.message);
		}
		throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, errors);
	}
	return result.data;
}

export function onError(error: Error, c: Context) {
	if (error instanceof ApiError) {
		return problemResponse(c, {
			status: error.status,
			code: error.code,
			title: error.title,
			...(error.detail ? { detail: error.detail } : {}),
			...(error.errors ? { errors: error.errors } : {}),
		});
	}
	if (error instanceof HTTPException) {
		const status = error.status;
		return problemResponse(c, {
			status,
			code: status === 403 ? "forbidden" : "http_error",
			title: status === 403 ? "Solicitud rechazada" : "Error en la solicitud",
			detail: error.message,
		});
	}
	console.error(
		JSON.stringify({
			level: "error",
			requestId: c.get("requestId"),
			message: error.message,
			stack: error.stack,
		}),
	);
	return problemResponse(c, {
		status: 500,
		code: "internal_error",
		title: "Error interno",
		detail: "Ocurrió un error inesperado. Si persiste, informa el código de la solicitud.",
	});
}
