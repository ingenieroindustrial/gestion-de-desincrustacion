import Dexie, { type EntityTable } from "dexie";
import type { PendingAction } from "../../shared/field/optimistic.ts";

/** Una acción de campo que espera llegar al servidor (§4.3: cola local en IndexedDB). */
export interface OutboxEntry {
	/** Orden de llegada; la cola se envía en este orden. */
	seq?: number;
	/** Clave de idempotencia (§8): el reintento nunca duplica la acción. */
	key: string;
	/** Quien registró: solo esa sesión envía la acción (ALCOA+, atribuible). */
	userId: string;
	orderId: string;
	orderCode: string;
	/** Qué cambia en la OD, para mostrar el estado esperado sin conexión. */
	action: PendingAction;
	/** Texto corto para la lista de pendientes. */
	label: string;
	path: string;
	body?: unknown;
	/** Foto comprimida (solo en `photo`). */
	blob?: Blob;
	/** Puntos no conformes calculados en el teléfono (solo en `atp`). */
	failing?: string[];
	headers?: Record<string, string>;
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
export class FieldDb extends Dexie {
	outbox!: EntityTable<OutboxEntry, "seq">;
	cache!: EntityTable<CacheEntry, "key">;

	constructor() {
		super("gestion-desincrustacion-campo");
		this.version(1).stores({
			outbox: "++seq, key, userId, orderId, state",
			cache: "key",
		});
	}
}

export const fieldDb = new FieldDb();
