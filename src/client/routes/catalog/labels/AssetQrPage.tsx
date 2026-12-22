import { QrCodeIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Role } from "../../../../shared/auth/roles.ts";
import { formatIsoDay } from "../../../../shared/format.ts";
import { ROOM_KIND_LABELS } from "../../../../shared/schemas/catalog-input.ts";
import { api } from "../../../lib/api.ts";
import { buttonClasses } from "../../../ui/Button.tsx";
import { OrderStateBadge } from "../../../ui/OrderStateBadge.tsx";
import { Message } from "../../../ui/Message.tsx";
import { PageHeader } from "../../common/PageHeader.tsx";
import { ORDERS_KEY, type OrderPage, toSearch } from "../../schedule/api.ts";
import { type Asset, byId, type Site, type Unit, useCatalogList } from "../api.ts";

const CATALOG_ROLES: Role[] = ["admin", "coordinator", "quality", "biomedical", "management"];

/** Destino del QR impreso (`/a/{token}`): la ficha del activo y la ronda de su visita abierta. */
export function AssetQrPage({ token, roles }: { token: string; roles: Role[] }) {
	const canRead = roles.some((r) => CATALOG_ROLES.includes(r));
	const asset = useQuery({
		queryKey: ["catalog", "assets", `qr:${token}`],
		queryFn: () =>
			api<Asset[]>(`/catalog/assets?qrToken=${encodeURIComponent(token)}&includeArchived=1`),
		enabled: canRead,
	});
	const code = asset.data?.[0]?.code;
	const open = useQuery({
		queryKey: [...ORDERS_KEY, "asset", code],
		queryFn: () =>
			api<OrderPage>(
				`/work-orders?${toSearch({ q: code, statuses: ["scheduled", "done"], sort: "date", dir: "asc" })}`,
			),
		enabled: code !== undefined,
	});
	const order = open.data?.items.find((o) => o.assetCode === code);
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const found = asset.data?.[0];
	const unit = found ? byId(units.data).get(found.unitId) : undefined;
	const site = found ? byId(sites.data).get(found.siteId) : undefined;

	return (
		<>
			<PageHeader title="Activo escaneado" eyebrow="Código QR" />
			<div className="flex max-w-xl flex-col gap-4 px-4 py-6 md:px-8">
				{!canRead ? (
					<Message tone="info" title="Su usuario no puede ver este activo">
						Pida al Administrador el acceso que necesita.
					</Message>
				) : asset.isPending ? (
					<p className="text-sm text-graphite">Buscando el activo…</p>
				) : !found ? (
					<Message tone="caution" title="Este QR no corresponde a ningún activo">
						La etiqueta puede ser de otra instalación o estar dañada. Busque el activo por su código
						en el catálogo.
					</Message>
				) : (
					<div className="surface flex flex-col gap-3 rounded-md p-5">
						<p className="flex items-center gap-2 text-sm text-graphite">
							<QrCodeIcon aria-hidden="true" size={18} />
							{found.class === "room" ? "Habitación" : "Equipo"}
							{found.roomKind
								? ` · ${ROOM_KIND_LABELS[found.roomKind as keyof typeof ROOM_KIND_LABELS]}`
								: ""}
						</p>
						<p className="font-mono text-2xl font-bold text-ink">{found.code}</p>
						<p className="text-lg text-ink">{found.name}</p>
						<p className="text-sm text-graphite">
							{[unit?.name, site?.name].filter(Boolean).join(" · ")}
							{found.roomCode ? ` · Habitación ${found.roomCode}` : ""}
						</p>
						{!found.active && (
							<Message tone="caution" title="Activo archivado">
								Ya no se programa. Retire la etiqueta o restaure el activo en el catálogo.
							</Message>
						)}
						{order && (
							<p className="flex flex-wrap items-center gap-2 text-sm">
								<OrderStateBadge status={order.status} scheduledDate={order.scheduledDate} />
								Visita del {formatIsoDay(order.scheduledDate)}
							</p>
						)}
						<div className="controls flex flex-wrap gap-2">
							{order && (
								<Link
									to="/ronda/$id"
									params={{ id: order.id }}
									className={buttonClasses("primary")}
								>
									Abrir la ronda
								</Link>
							)}
							{roles.includes("admin") && (
								<Link to="/catalogo/activos" className={buttonClasses("secondary")}>
									Ver en el catálogo
								</Link>
							)}
						</div>
					</div>
				)}
			</div>
		</>
	);
}
