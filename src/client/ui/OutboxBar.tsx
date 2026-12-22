import { CloudArrowUpIcon, CloudSlashIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { dismissRejected, flushOutbox } from "../offline/outbox.ts";
import { useOutbox } from "../offline/useOutbox.ts";
import { Button } from "./Button.tsx";
import { Message } from "./Message.tsx";

/** Lo registrado sin señal: cuántas acciones esperan y cuáles rechazó el servidor (§4.3). */
export function OutboxBar({ orderId }: { orderId?: string }) {
	const client = useQueryClient();
	const { pending, rejected, online, syncing } = useOutbox(orderId);
	if (online && pending === 0 && rejected.length === 0) return null;
	const Icon = online ? CloudArrowUpIcon : CloudSlashIcon;
	return (
		<div className="rise flex flex-col gap-3">
			{(!online || pending > 0) && (
				<div
					role="status"
					className="flex min-h-12 flex-wrap items-center gap-3 rounded-lg border border-caution/40 bg-caution-wash px-4 py-2 text-sm"
				>
					<Icon aria-hidden="true" size={22} className="text-caution" />
					<p className="flex-1">
						<span className="font-semibold">{online ? "Por enviar" : "Sin conexión"}.</span>{" "}
						{pending === 0
							? "Puedes seguir: lo que registres se envía al volver la señal."
							: `${pending} ${pending === 1 ? "registro guardado" : "registros guardados"} en este dispositivo.`}
					</p>
					{online && pending > 0 && (
						<Button variant="secondary" disabled={syncing} onClick={() => void flushOutbox(client)}>
							{syncing ? "Enviando…" : "Enviar ahora"}
						</Button>
					)}
				</div>
			)}
			{rejected.map((e) => (
				<Message
					key={e.seq}
					tone="fail"
					title={`${e.assetCode}: ${e.error?.title ?? "El servidor no aceptó el registro"}`}
					action={
						<Button variant="secondary" onClick={() => void dismissRejected(e.seq as number)}>
							Entendido
						</Button>
					}
				>
					{e.label}. {e.error?.detail}
				</Message>
			))}
		</div>
	);
}
