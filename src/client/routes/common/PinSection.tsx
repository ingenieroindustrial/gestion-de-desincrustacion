import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatTime } from "../../../shared/format.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Field } from "../../ui/Field.tsx";
import { Message } from "../../ui/Message.tsx";
import { pinStateQuery } from "../handover/api.ts";

/** PIN personal para recibir entregas (ADR 0023). Se confirma con la contraseña. */
export function PinSection() {
	const queryClient = useQueryClient();
	const { data } = useQuery(pinStateQuery);
	const [pin, setPin] = useState("");
	const [confirm, setConfirm] = useState("");
	const [password, setPassword] = useState("");
	const [shown, setShown] = useState(false);
	const save = useMutation({
		mutationFn: () => api("/auth/pin", { method: "PUT", body: { pin, currentPassword: password } }),
		onSuccess: async () => {
			setPin("");
			setConfirm("");
			setPassword("");
			setShown(false);
			await queryClient.invalidateQueries({ queryKey: pinStateQuery.queryKey });
		},
	});
	const server = (name: string) =>
		save.error instanceof ApiProblem ? save.error.fieldError(name) : undefined;
	const errors = {
		pin: shown && !/^\d{4,6}$/.test(pin) ? "El PIN debe tener de 4 a 6 dígitos." : server("pin"),
		confirm: shown && confirm !== pin ? "Los dos PIN no coinciden." : undefined,
		password: shown && !password ? "Escriba su contraseña actual." : server("currentPassword"),
	};
	return (
		<section aria-labelledby="pin-titulo" className="flex flex-col gap-4 border-t border-rule pt-6">
			<div className="flex flex-col gap-1">
				<h2 id="pin-titulo" className="text-lg font-semibold">
					PIN para recibir entregas
				</h2>
				<p className="text-sm text-graphite">
					Con este PIN firma las entregas de desincrustación de su servicio. No lo comparta:
					equivale a su firma.
				</p>
				<p className="text-sm font-semibold">
					{data?.hasPin ? "Ya tiene un PIN. Puede cambiarlo aquí." : "Todavía no tiene PIN."}
					{data?.lockedUntil && ` Bloqueado hasta las ${formatTime(data.lockedUntil)}.`}
				</p>
			</div>
			<form
				className="flex flex-col gap-4"
				onSubmit={(e) => {
					e.preventDefault();
					setShown(true);
					if (!/^\d{4,6}$/.test(pin) || pin !== confirm || !password) return;
					save.mutate();
				}}
			>
				<div className="grid gap-4 sm:grid-cols-2">
					<Field
						label={data?.hasPin ? "PIN nuevo" : "PIN"}
						type="password"
						inputMode="numeric"
						autoComplete="off"
						maxLength={6}
						size="field"
						value={pin}
						onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
						error={errors.pin}
						hint="De 4 a 6 dígitos, sin repetidos ni secuencias."
					/>
					<Field
						label="Repita el PIN"
						type="password"
						inputMode="numeric"
						autoComplete="off"
						maxLength={6}
						size="field"
						value={confirm}
						onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))}
						error={errors.confirm}
					/>
				</div>
				<Field
					label="Contraseña actual"
					type="password"
					autoComplete="current-password"
					size="field"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
					error={errors.password}
				/>
				{save.isSuccess && <Message tone="ok" title="Se guardó su PIN" />}
				{save.error && !server("pin") && !server("currentPassword") && (
					<Message tone="fail" title="No se guardó el PIN">
						{save.error instanceof ApiProblem ? save.error.problem.detail : "Intente de nuevo."}
					</Message>
				)}
				<Button type="submit" size="field" variant="secondary" disabled={save.isPending}>
					{save.isPending ? "Guardando…" : data?.hasPin ? "Cambiar PIN" : "Guardar PIN"}
				</Button>
			</form>
		</section>
	);
}
