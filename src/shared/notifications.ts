/** Tipos de notificación en la aplicación (§4.8, ADR 0024 y 0028) y a quién llegan. */
export const NOTIFICATION_KINDS = [
	{ key: "order_overdue", label: "Orden vencida", audience: "Coordinación y Biomédica" },
	{ key: "round_pending", label: "Ronda sin firmar", audience: "Coordinación y Biomédica" },
	{
		key: "supplies_expiring",
		label: "Luminómetro o lote de hisopos por vencer",
		audience: "Coordinación y Administración",
	},
	{ key: "daily_summary", label: "Resumen diario", audience: "Coordinación y Biomédica" },
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["key"];

export const NOTIFICATION_KIND_KEYS = NOTIFICATION_KINDS.map((k) => k.key) as [
	NotificationKind,
	...NotificationKind[],
];
