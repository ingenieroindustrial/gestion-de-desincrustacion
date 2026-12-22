import type { QueryClient } from "@tanstack/react-query";
import { uuidv7 } from "../../shared/ids.ts";
import { queryClient as appClient, sessionQuery } from "../auth/session.ts";
import { ApiProblem, api } from "../lib/api.ts";
import { openFieldDb, type OutboxEntry } from "./db.ts";

/** Respuestas que no se reintentan: dependen de la sesión, no de la acción. */
const RETRY_LATER = new Set([401, 403, 408, 429]);

type Listener = () => void;
const listeners = new Set<Listener>();
let flushing: Promise<void> | null = null;
let lastSync: string | null = null;

function notify() {
	for (const l of listeners) l();
}

export function subscribeOutbox(listener: Listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function lastSyncAt() {
	return lastSync;
}

export function isFlushing() {
	return flushing !== null;
}

export type NewEntry = Omit<
	OutboxEntry,
	"seq" | "key" | "userId" | "createdAt" | "attempts" | "state"
>;

/** Usuario de la sesión actual; la cola de otra persona no se envía con esta sesión. */
export function currentUserId(): string | null {
	return appClient.getQueryData(sessionQuery.queryKey)?.id ?? null;
}

/** Guarda la acción en el teléfono y trata de enviarla de inmediato. */
export async function enqueue(entry: NewEntry, client?: QueryClient): Promise<OutboxEntry> {
	const userId = currentUserId();
	if (!userId) throw new Error("La sesión terminó. Ingrese de nuevo para registrar.");
	const full: OutboxEntry = {
		...entry,
		userId,
		key: uuidv7(),
		createdAt: new Date().toISOString(),
		attempts: 0,
		state: "pending",
	};
	const seq = await (await openFieldDb()).outbox.add(full);
	if (seq !== undefined) full.seq = seq;
	notify();
	void flushOutbox(client);
	return full;
}

/**
 * Envía la acción de una vez y espera la respuesta. Sin señal queda en la cola y se
 * envía sola al volver la conexión: devuelve `queued`.
 */
export async function submit(entry: NewEntry): Promise<"sent" | "queued"> {
	// Si ya hay algo en cola para esta orden, se respeta el orden de llegada.
	const waiting = await (
		await openFieldDb()
	).outbox
		.where("orderId")
		.equals(entry.orderId)
		.filter((e) => e.state === "pending")
		.count();
	if (waiting === 0) {
		try {
			await api(entry.path, { method: "POST", body: entry.body });
			return "sent";
		} catch (error) {
			if (!(error instanceof ApiProblem && error.code === "network_error")) throw error;
		}
	}
	await enqueue(entry, appClient);
	return "queued";
}

async function send(entry: OutboxEntry): Promise<"sent" | "rejected" | "offline" | "later"> {
	let response: Response;
	try {
		response = await fetch(`/api/v1${entry.path}`, {
			method: "POST",
			credentials: "same-origin",
			headers: { "idempotency-key": entry.key, "content-type": "application/json" },
			body: JSON.stringify(entry.body),
		});
	} catch {
		return "offline";
	}
	if (response.ok) return "sent";
	if (response.status >= 500 || RETRY_LATER.has(response.status)) return "later";
	let problem: { title?: string; detail?: string; code?: string } = {};
	try {
		problem = (await response.json()) as typeof problem;
	} catch {
		// Sin cuerpo legible: se usa el texto genérico.
	}
	await (
		await openFieldDb()
	).outbox.update(entry.seq as number, {
		state: "rejected",
		attempts: entry.attempts + 1,
		error: {
			title: problem.title ?? "El servidor rechazó la acción",
			code: problem.code ?? "rejected",
			...(problem.detail ? { detail: problem.detail } : {}),
		},
	});
	return "rejected";
}

/**
 * Envía la cola en orden. Si una acción de una OD es rechazada, las siguientes de
 * esa misma OD se marcan también: el servidor manda y se avisa al usuario (§4.3).
 */
export function flushOutbox(client?: QueryClient): Promise<void> {
	if (flushing) return flushing;
	if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.resolve();
	flushing = (async () => {
		notify();
		try {
			const userId = currentUserId();
			const pending = (
				await (await openFieldDb()).outbox.where("state").equals("pending").sortBy("seq")
			).filter((e) => e.userId === userId);
			const blocked = new Set<string>();
			let sent = 0;
			for (const entry of pending) {
				if (blocked.has(entry.orderId)) {
					await (
						await openFieldDb()
					).outbox.update(entry.seq as number, {
						state: "rejected",
						error: {
							code: "blocked_by_previous",
							title: "No se envió",
							detail: "Una acción anterior de esta orden fue rechazada.",
						},
					});
					continue;
				}
				const result = await send(entry);
				if (result === "offline" || result === "later") {
					if (result === "later")
						await (
							await openFieldDb()
						).outbox.update(entry.seq as number, { attempts: entry.attempts + 1 });
					break;
				}
				if (result === "rejected") blocked.add(entry.orderId);
				else {
					await (await openFieldDb()).outbox.delete(entry.seq as number);
					sent += 1;
				}
				notify();
			}
			const left = await (
				await openFieldDb()
			).outbox
				.where("state")
				.equals("pending")
				.filter((e) => e.userId === userId)
				.count();
			if (left === 0) lastSync = new Date().toISOString();
			if ((sent > 0 || blocked.size > 0) && client)
				await Promise.all(
					[["work-orders"], ["rounds"]].map((queryKey) => client.invalidateQueries({ queryKey })),
				);
		} finally {
			flushing = null;
			notify();
		}
	})();
	return flushing;
}

/** Descarta una acción rechazada después de que el usuario la vio. */
export async function dismissRejected(seq: number) {
	await (await openFieldDb()).outbox.delete(seq);
	notify();
}

/** Sincroniza al volver la señal y cada minuto mientras haya pendientes. */
export function startOutboxSync(client: QueryClient) {
	const run = () => void flushOutbox(client);
	window.addEventListener("online", run);
	const timer = window.setInterval(run, 60_000);
	run();
	return () => {
		window.removeEventListener("online", run);
		window.clearInterval(timer);
	};
}
