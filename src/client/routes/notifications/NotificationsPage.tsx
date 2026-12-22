import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { formatDateTime } from "../../../shared/format.ts";
import { api } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { EmptyState } from "../../ui/Message.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { type NotificationItem, notificationsQuery } from "./api.ts";

/** Centro de notificaciones (§4.8): avisos en la aplicación, sin correo ni push (ADR 0024). */
export function NotificationsPage() {
	const client = useQueryClient();
	const navigate = useNavigate();
	const { data, isPending } = useQuery(notificationsQuery);
	const refresh = () => client.invalidateQueries({ queryKey: ["notifications"] });
	const readAll = useMutation({
		mutationFn: () => api("/notifications/read-all", { method: "POST" }),
		onSuccess: refresh,
	});
	const open = async (n: NotificationItem) => {
		if (!n.readAt) {
			await api(`/notifications/${n.id}/read`, { method: "POST" });
			await refresh();
		}
		if (n.link) await navigate({ to: n.link });
	};
	return (
		<div className="flex flex-col">
			<PageHeader
				title="Notificaciones"
				actions={
					(data?.unread ?? 0) > 0 && (
						<Button
							variant="secondary"
							onClick={() => readAll.mutate()}
							disabled={readAll.isPending}
						>
							Marcar todas como leídas
						</Button>
					)
				}
			>
				Avisos de tus órdenes y de tu alcance. Elige cuáles recibir en{" "}
				<Link to="/perfil">Perfil</Link>.
			</PageHeader>
			<div className="px-4 py-6 md:px-8">
				{isPending && <p className="text-graphite">Cargando…</p>}
				{data && data.items.length === 0 && (
					<EmptyState title="Sin notificaciones">
						Cuando algo requiera tu atención, aparecerá aquí.
					</EmptyState>
				)}
				{data && data.items.length > 0 && (
					<ul className="surface flex flex-col overflow-hidden lg:max-w-3xl [&>li:last-child]:border-b-0">
						{data.items.map((n) => (
							<li key={n.id} className="border-b border-rule">
								<button
									type="button"
									onClick={() => void open(n)}
									className={cx(
										"flex min-h-14 w-full flex-col items-start gap-0.5 px-4 py-3 text-left hover:bg-paper-sunk",
										!n.readAt && "border-l-4 border-brand bg-paper-raised",
									)}
								>
									<span className="flex w-full flex-wrap items-baseline justify-between gap-2">
										<span className={cx("text-sm", !n.readAt && "font-semibold")}>
											{n.title}
											{!n.readAt && <span className="sr-only"> (sin leer)</span>}
										</span>
										<span className="font-mono text-2xs text-graphite tabular">
											{formatDateTime(n.createdAt)}
										</span>
									</span>
									<span className="text-sm text-graphite">{n.body}</span>
								</button>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	);
}
