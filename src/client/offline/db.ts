import type { Dexie, EntityTable } from "dexie";

/** Una acción de campo que espera llegar al servidor (§4.3: cola local en IndexedDB). */
export interface OutboxEntry {
	/** Orden de llegada; la cola se envía en este orden. */
	seq?: number;
	/** Clave de idempotencia (§8): el reintento nunca duplica la acción. */
	key: string;
	/** Quien registró: solo esa sesión envía la acción (ALCOA+, atribuible). */
	userId: string;
	orderId: string;
	/** Código de la habitación o del equipo, para la lista de pendientes. */
	assetCode: string;
	action: "done" | "pending" | "round" | "signature";
	/** Texto corto para la lista de pendientes. */
	label: string;
	path: string;
	body: unknown;
	createdAt: string;
	attempts: number;
	state: "pending" | "rejected";
	/** Respuesta del servidor cuando rechazó la acción (gana el servidor). */
	error?: { title: string; detail?: string; code: string };
}

export interface CacheEntry {
	key: string;
	value: unknown;
	savedAt: string;
}

/** Base local del teléfono. Las copias se borran al cerrar sesión; la cola espera a su autor. */
export type FieldDb = Dexie & {
	outbox: EntityTable<OutboxEntry, "seq">;
	cache: EntityTable<CacheEntry, "key">;
};

let opening: Promise<FieldDb> | undefined;

/**
 * Abre la base local. Dexie se descarga aparte, después de pintar la pantalla:
 * así el JS inicial de las vistas de campo cabe en el presupuesto de §10.
 */
export function openFieldDb(): Promise<FieldDb> {
	opening ??= import("dexie").then(({ Dexie }) => {
		const db = new Dexie("gestion-desincrustacion-campo") as FieldDb;
		db.version(1).stores({
			outbox: "++seq, key, userId, orderId, state",
			cache: "key",
		});
		return db;
	});
	return opening;
}
