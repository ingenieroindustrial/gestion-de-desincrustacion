import { ApiProblem, api } from "../lib/api.ts";
import { openFieldDb } from "./db.ts";

/**
 * Lee de la API y guarda una copia en el teléfono. Sin señal, responde con la
 * última copia: Mi turno y las órdenes abiertas siguen disponibles (§4.3).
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
