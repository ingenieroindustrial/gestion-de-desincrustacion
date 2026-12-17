import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.ts";
import { Checkbox } from "../../ui/Select.tsx";

interface Preference {
	key: string;
	label: string;
	audience: string;
	enabled: boolean;
}

/** Preferencias por usuario: qué avisos recibir en la aplicación. */
export function NotificationPreferences() {
	const client = useQueryClient();
	const { data } = useQuery({
		queryKey: ["notifications", "preferences"],
		queryFn: () => api<{ kinds: Preference[] }>("/notifications/preferences"),
	});
	const save = useMutation({
		mutationFn: (body: { kind: string; enabled: boolean }) =>
			api("/notifications/preferences", { method: "PUT", body }),
		onSuccess: () => client.invalidateQueries({ queryKey: ["notifications", "preferences"] }),
	});
	return (
		<section className="surface flex flex-col gap-2 p-4" aria-labelledby="avisos">
			<h2 id="avisos" className="text-base font-semibold">
				Notificaciones
			</h2>
			<p className="text-sm text-graphite">
				Solo llegan los avisos que corresponden a su rol y su alcance. Se ven en la campana de la
				barra superior; no se envían correos.
			</p>
			<ul className="flex flex-col">
				{data?.kinds.map((k) => (
					<li key={k.key}>
						<Checkbox
							label={k.label}
							hint={k.audience}
							checked={k.enabled}
							onChange={(enabled) => save.mutate({ kind: k.key, enabled })}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}
