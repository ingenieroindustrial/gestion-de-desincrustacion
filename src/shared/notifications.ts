/** Tipos de notificación en la aplicación (§4.8, ADR 0024) y a quién llegan. */
export const NOTIFICATION_KINDS = [
	{ key: "order_assigned", label: "Orden asignada", audience: "Responsable asignado" },
	{ key: "order_due_soon", label: "Orden por vencer", audience: "Responsable asignado" },
	{ key: "order_overdue", label: "Orden vencida", audience: "Coordinación" },
	{ key: "atp_nonconforming", label: "Luminometría no conforme", audience: "Coordinación" },
	{ key: "order_escalated", label: "Orden escalada", audience: "Coordinación" },
	{ key: "equipment_unfit", label: "Equipo no apto sin resolver", audience: "Coordinación" },
	{ key: "signature_pending", label: "Firma de entrega pendiente", audience: "Coordinación" },
	{
		key: "supplies_expiring",
		label: "Luminómetro o lote de hisopos por vencer",
		audience: "Coordinación y Administración",
	},
	{ key: "new_request", label: "Solicitud nueva", audience: "Coordinación" },
	{ key: "daily_summary", label: "Resumen diario", audience: "Coordinación" },
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["key"];

export const NOTIFICATION_KIND_KEYS = NOTIFICATION_KINDS.map((k) => k.key) as [
	NotificationKind,
	...NotificationKind[],
];
