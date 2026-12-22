import { KeyIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { api, ApiProblem } from "../lib/api.ts";
import { Button } from "../ui/Button.tsx";
import { Field } from "../ui/Field.tsx";
import { Message } from "../ui/Message.tsx";
import { queryClient, sessionQuery, useSession } from "./session.ts";

/** Cambio de contraseña: obligatorio con contraseña temporal, opcional desde Perfil. */
export function ChangePasswordPage() {
	const session = useSession();
	const navigate = useNavigate();
	const [currentPassword, setCurrentPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmation, setConfirmation] = useState("");
	const [mismatch, setMismatch] = useState(false);

	const change = useMutation({
		mutationFn: () =>
			api("/auth/change-password", { method: "POST", body: { currentPassword, newPassword } }),
		onSuccess: async () => {
			queryClient.setQueryData(sessionQuery.queryKey, { ...session, mustChangePassword: false });
			await navigate({ to: "/" });
		},
	});
	const problem = change.error instanceof ApiProblem ? change.error : null;

	function submit(event: FormEvent) {
		event.preventDefault();
		const differs = newPassword !== confirmation;
		setMismatch(differs);
		if (!differs) change.mutate();
	}

	return (
		<div className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 py-8">
			<div className="flex flex-col gap-2">
				<h1 className="text-2xl font-semibold">Cambiar contraseña</h1>
				{session.mustChangePassword ? (
					<Message tone="info" title="Tu contraseña es temporal">
						Elige una contraseña personal para continuar. Al guardarla se cerrarán tus sesiones en
						otros equipos.
					</Message>
				) : (
					<p className="text-sm text-graphite">
						Al guardarla se cerrarán tus sesiones en otros equipos.
					</p>
				)}
			</div>
			<form onSubmit={submit} noValidate className="flex flex-col gap-5">
				<input
					type="text"
					name="username"
					autoComplete="username"
					value={session.username}
					readOnly
					hidden
				/>
				<Field
					label="Contraseña actual"
					size="field"
					type="password"
					autoComplete="current-password"
					value={currentPassword}
					onChange={(e) => setCurrentPassword(e.target.value)}
					error={problem?.fieldError("currentPassword")}
				/>
				<Field
					label="Contraseña nueva"
					size="field"
					type="password"
					autoComplete="new-password"
					value={newPassword}
					onChange={(e) => setNewPassword(e.target.value)}
					hint="Mínimo 10 caracteres, combinando letras con números o símbolos. No uses tu nombre de usuario."
					error={problem?.fieldError("newPassword")}
				/>
				<Field
					label="Repite la contraseña nueva"
					size="field"
					type="password"
					autoComplete="new-password"
					value={confirmation}
					onChange={(e) => setConfirmation(e.target.value)}
					error={mismatch ? "Las contraseñas no coinciden. Escríbela de nuevo." : undefined}
				/>
				{problem && !problem.problem.errors && (
					<Message tone="fail" title={problem.problem.title}>
						{problem.problem.detail}
					</Message>
				)}
				<Button
					type="submit"
					size="field"
					block
					icon={<KeyIcon size={24} />}
					disabled={change.isPending}
				>
					{change.isPending ? "Guardando…" : "Guardar contraseña"}
				</Button>
			</form>
		</div>
	);
}
