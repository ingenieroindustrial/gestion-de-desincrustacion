/**
 * Cliente de la API: JSON con la cookie de sesión y errores problem+json
 * convertidos en `ApiProblem` con textos en español.
 */
export interface ProblemBody {
	title: string;
	status: number;
	code: string;
	detail?: string;
	errors?: Record<string, string[]>;
	requestId?: string;
}

export class ApiProblem extends Error {
	constructor(readonly problem: ProblemBody) {
		super(problem.title);
	}

	get code() {
		return this.problem.code;
	}

	get status() {
		return this.problem.status;
	}

	fieldError(field: string): string | undefined {
		return this.problem.errors?.[field]?.join(" ");
	}
}

const OFFLINE: ProblemBody = {
	title: "Sin conexión con el servidor",
	status: 0,
	code: "network_error",
	detail: "Revise la conexión a internet e intente de nuevo.",
};

export async function api<T>(
	path: string,
	init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
	let response: Response;
	try {
		response = await fetch(`/api/v1${path}`, {
			method: init.method ?? "GET",
			credentials: "same-origin",
			headers: {
				...(init.body === undefined ? {} : { "content-type": "application/json" }),
				...init.headers,
			},
			...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
		});
	} catch {
		throw new ApiProblem(OFFLINE);
	}
	if (response.status === 204) return undefined as T;
	const type = response.headers.get("content-type") ?? "";
	if (!response.ok) {
		if (type.includes("json")) throw new ApiProblem((await response.json()) as ProblemBody);
		throw new ApiProblem({
			title: "Error del servidor",
			status: response.status,
			code: "http_error",
			detail: "Intente de nuevo en unos minutos.",
		});
	}
	return (await response.json()) as T;
}
