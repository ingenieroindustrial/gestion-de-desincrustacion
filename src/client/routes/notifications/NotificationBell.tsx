import { BellIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cx } from "../../ui/cx.ts";
import { notificationsQuery } from "./api.ts";

/** Campana de la barra superior: lleva al centro de notificaciones y dice cuántas faltan por leer. */
export function NotificationBell({ size = "desk" }: { size?: "desk" | "field" }) {
	const { data } = useQuery(notificationsQuery);
	const unread = data?.unread ?? 0;
	const label =
		unread === 0 ? "Notificaciones, ninguna sin leer" : `Notificaciones, ${unread} sin leer`;
	return (
		<Link
			to="/notificaciones"
			aria-label={label}
			title={label}
			className={cx(
				"relative inline-flex items-center justify-center rounded-sm text-ink no-underline hover:bg-paper-sunk",
				size === "field" ? "size-12" : "size-9",
			)}
			activeProps={{ "aria-current": "page", className: "bg-highlight" }}
		>
			<BellIcon aria-hidden size={size === "field" ? 26 : 20} />
			{unread > 0 && (
				<span
					aria-hidden="true"
					className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-fail px-1 text-center font-mono text-2xs leading-5 font-semibold text-on-status tabular"
				>
					{unread > 99 ? "99+" : unread}
				</span>
			)}
		</Link>
	);
}
