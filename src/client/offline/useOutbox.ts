import { useEffect, useState } from "react";
import { openFieldDb, type OutboxEntry } from "./db.ts";
import { currentUserId, isFlushing, lastSyncAt, subscribeOutbox } from "./outbox.ts";

export interface OutboxState {
	entries: OutboxEntry[];
	pending: number;
	rejected: OutboxEntry[];
	online: boolean;
	syncing: boolean;
	lastSync: string | null;
}

/** Estado de la cola local, siempre visible en campo (§4.3). */
export function useOutbox(orderId?: string): OutboxState {
	const [entries, setEntries] = useState<OutboxEntry[]>([]);
	const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
	const [, force] = useState(0);
	useEffect(() => {
		const userId = currentUserId();
		let cancelled = false;
		let sub: { unsubscribe: () => void } | undefined;
		void Promise.all([openFieldDb(), import("dexie")]).then(([db, { liveQuery }]) => {
			if (cancelled) return;
			sub = liveQuery(async () => {
				const rows = orderId
					? await db.outbox.where("orderId").equals(orderId).sortBy("seq")
					: await db.outbox.orderBy("seq").toArray();
				return rows.filter((e) => e.userId === userId);
			}).subscribe({ next: setEntries, error: () => setEntries([]) });
		});
		const update = () => setOnline(navigator.onLine);
		window.addEventListener("online", update);
		window.addEventListener("offline", update);
		const unsubscribe = subscribeOutbox(() => force((n) => n + 1));
		return () => {
			cancelled = true;
			sub?.unsubscribe();
			window.removeEventListener("online", update);
			window.removeEventListener("offline", update);
			unsubscribe();
		};
	}, [orderId]);
	return {
		entries,
		pending: entries.filter((e) => e.state === "pending").length,
		rejected: entries.filter((e) => e.state === "rejected"),
		online,
		syncing: isFlushing(),
		lastSync: lastSyncAt(),
	};
}
