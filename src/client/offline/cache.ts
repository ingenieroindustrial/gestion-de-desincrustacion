import { ApiProblem, api } from "../lib/api.ts";
import { openFieldDb } from "./db.ts";

/**
 * Lee de la API y guarda una copia en el teléfono. Sin señal, responde con la
 * última copia: Seguimiento y las rondas abiertas siguen disponibles (§4.3).
 */
export async function cachedApi<T>(path: string): Promise<T & { offlineCopy?: string }> {
	try {
		const value = await api<T>(path);
		void openFieldDb().then((db) =>
			db.cache.put({ key: path, value, savedAt: new Date().toISOString() }),
		);
		return value as T & { offlineCopy?: string };
	} catch (error) {
		if (error instanceof ApiProblem && error.code === "network_error") {
			const copy = await (await openFieldDb()).cache.get(path);
			if (copy) return { ...(copy.value as T), offlineCopy: copy.savedAt };
		}
		throw error;
	}
}

/** Borra las copias locales al salir de la cuenta; la cola espera a que su autor vuelva a ingresar. */
export async function clearFieldCache() {
	await (await openFieldDb()).cache.clear();
}

/** Borrador local de una ronda: lo escrito no se pierde si se cierra la pantalla. */
const draftKey = (orderId: string) => `borrador:${orderId}`;

export async function loadDraft<T>(orderId: string): Promise<{ value: T; savedAt: string } | null> {
	const entry = await (await openFieldDb()).cache.get(draftKey(orderId));
	return entry ? { value: entry.value as T, savedAt: entry.savedAt } : null;
}
export async function saveDraft(orderId: string, value: unknown) {
	await (
		await openFieldDb()
	).cache.put({ key: draftKey(orderId), value, savedAt: new Date().toISOString() });
}
export async function dropDraft(orderId: string) {
	await (await openFieldDb()).cache.delete(draftKey(orderId));
}

/** Vigencia de una ronda guardada para trabajar sin señal. */
const WARM_MS = 6 * 3_600_000;

/** Deja listas en el teléfono las firmas y las rondas de las próximas visitas, una por una. */
export async function warmRounds(orderIds: readonly string[]) {
	if (typeof navigator !== "undefined" && !navigator.onLine) return;
	const db = await openFieldDb();
	for (const path of ["/signers", ...orderIds.map((id) => `/rounds/${id}`)]) {
		const copy = await db.cache.get(path);
		if (copy && Date.now() - Date.parse(copy.savedAt) < WARM_MS) continue;
		try {
			await cachedApi(path);
		} catch {
			return;
		}
	}
}
