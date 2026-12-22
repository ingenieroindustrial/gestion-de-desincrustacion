import { SignInIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import logoUrl from "../assets/logo-medical.png";
import { api, ApiProblem } from "../lib/api.ts";
import { Button } from "../ui/Button.tsx";
import { Field } from "../ui/Field.tsx";
import { LegalFooter } from "../shell/LegalFooter.tsx";
import { Zero } from "../mascot/Zero.tsx";
import { Message } from "../ui/Message.tsx";
import { queryClient, type Session, sessionQuery } from "./session.ts";

interface LoginResponse {
	user: Pick<Session, "id" | "username" | "fullName">;
	roles: Session["roles"];
	mustChangePassword: boolean;
}

/** Ingreso con usuario y contraseña (ADR 0002 y 0015). Sin registro abierto. */
export function LoginPage() {
	const navigate = useNavigate();
	const { redirect } = useSearch({ from: "/ingresar" });
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");

	const login = useMutation({
		mutationFn: () =>
			api<LoginResponse>("/auth/login", { method: "POST", body: { username, password } }),
		onSuccess: async (data) => {
			queryClient.setQueryData(sessionQuery.queryKey, {
				...data.user,
				roles: data.roles,
				mustChangePassword: data.mustChangePassword,
			});
			await navigate({ to: data.mustChangePassword ? "/cambiar-contrasena" : (redirect ?? "/") });
		},
	});

	const problem = login.error instanceof ApiProblem ? login.error : null;

	function submit(event: FormEvent) {
		event.preventDefault();
		login.mutate();
	}

	return (
		<div className="flex min-h-dvh flex-col">
			<main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
				{/* De pie sobre la tarjeta; en pantallas bajas cede el espacio al formulario. */}
				<Zero
					pose="thumbs"
					className="relative z-10 -mb-2 h-40 self-center [@media(height<46rem)]:hidden"
				/>
				<div className="rise surface flex flex-col gap-8 p-6 shadow-(--shadow-float) sm:p-8">
					<div className="flex items-center gap-4">
						<img
							src={logoUrl}
							alt="Medical"
							width={67}
							height={48}
							className="h-12 w-auto night:rounded-xs night:bg-white"
						/>
						<div className="border-l border-rule pl-4">
							<h1 className="font-semibold leading-tight">Gestión de Desincrustación</h1>
							<p className="text-sm text-graphite">Ingresa con tu usuario</p>
						</div>
					</div>

					<form
						onSubmit={submit}
						noValidate
						className="flex flex-col gap-5"
						aria-describedby={problem ? "ingreso-error" : undefined}
					>
						{problem && !problem.problem.errors && (
							<div id="ingreso-error">
								<Message tone="fail" title={problem.problem.title}>
									{problem.problem.detail}
								</Message>
							</div>
						)}
						<Field
							label="Usuario"
							size="field"
							name="username"
							autoComplete="username"
							autoCapitalize="none"
							spellCheck={false}
							value={username}
							onChange={(e) => setUsername(e.target.value)}
							error={problem?.fieldError("username")}
							required
						/>
						<Field
							label="Contraseña"
							size="field"
							type="password"
							name="password"
							autoComplete="current-password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							error={problem?.fieldError("password")}
							required
						/>
						<Button
							type="submit"
							size="field"
							block
							icon={<SignInIcon size={24} />}
							disabled={login.isPending}
						>
							{login.isPending ? "Ingresando…" : "Ingresar"}
						</Button>
					</form>

					<p className="text-sm text-graphite">
						¿Olvidaste tu contraseña? Pide al Administrador que la restablezca. Recibirás una
						contraseña temporal que deberás cambiar al ingresar.
					</p>
				</div>
			</main>
			<LegalFooter />
		</div>
	);
}
