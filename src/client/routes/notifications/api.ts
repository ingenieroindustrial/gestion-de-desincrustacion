import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api.ts";

export interface NotificationItem {
	id: string;
	kind: string;
	title: string;
	body: string;
	link: string | null;
	readAt: string | null;
	createdAt: string;
}

export const notificationsQuery = queryOptions({
	queryKey: ["notifications"],
	queryFn: () =>
		api<{ items: NotificationItem[]; unread: number; nextBefore: string | null }>("/notifications"),
	refetchInterval: 60_000,
	refetchIntervalInBackground: false,
});
