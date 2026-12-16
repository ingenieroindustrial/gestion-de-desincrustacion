import { CopyIcon, KeyIcon, LockOpenIcon, UserPlusIcon } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { type Role, ROLE_LABELS, ROLES } from "../../../shared/auth/roles.ts";
import { formatDateTime } from "../../../shared/format.ts";
import type { RoleGrant } from "../../auth/session.ts";
import { queryClient, useSession } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Field } from "../../ui/Field.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { PageHeader } from "../common/PageHeader.tsx";

interface AdminUser {
	id: string;
	username: string;
	fullName: string;
	jobTitle: string | null;
	active: boolean;
	mustChangePassword: boolean;
	lockedUntil: string | null;
	lastLoginAt: string | null;
	roles: RoleGrant[];
}

const usersQuery = {
	queryKey: ["admin", "users"],
	queryFn: () => api<AdminUser[]>("/admin/users"),
};

/** Credencial recién generada: se muestra una sola vez (ADR 0002). */
function OneTimeCredential({
	username,
	password,
	onClose,
}: {
	username: string;
	password: string;
	onClose: () => void;
}) {
	const [copied, setCopied] = useState(false);
	return (
		<Message tone="ok" title={`Credenciales de ${username}`}>
			<p>
				Entréguelas a la persona. La contraseña no se volverá a mostrar y deberá cambiarla al
				ingresar.
			</p>
			<dl className="mt-3 grid grid-cols-[7rem_1fr] gap-y-1 text-ink">
				<dt className="text-graphite">Usuario</dt>
				<dd className="font-mono">{username}</dd>
				<dt className="text-graphite">Contraseña</dt>
				<dd className="font-mono text-lg font-semibold">{password}</dd>
			</dl>
			<div className="mt-3 flex gap-2">
				<Button
					variant="secondary"
					icon={<CopyIcon size={16} />}
					onClick={async () => {
						await navigator.clipboard.writeText(`Usuario: ${username}\nContraseña: ${password}`);
						setCopied(true);
					}}
				>
					{copied ? "Copiadas" : "Copiar"}
				</Button>
				<Button variant="quiet" onClick={onClose}>
					Ya las entregué
				</Button>
			</div>
		</Message>
	);
}

function CreateUserForm({
	onCreated,
}: {
	onCreated: (username: string, password: string | undefined) => void;
}) {
	const [fullName, setFullName] = useState("");
	const [username, setUsername] = useState("");
	const [jobTitle, setJobTitle] = useState("");
	const [roles, setRoles] = useState<Role[]>(["operator"]);

	const create = useMutation({
		mutationFn: () =>
			api<{ user: AdminUser; temporaryPassword?: string }>("/admin/users", {
				method: "POST",
				body: {
					fullName,
					...(username.trim() ? { username } : {}),
					...(jobTitle.trim() ? { jobTitle } : {}),
					roles: roles.map((role) => ({ role })),
				},
			}),
		onSuccess: async (data) => {
			onCreated(data.user.username, data.temporaryPassword);
			setFullName("");
			setUsername("");
			setJobTitle("");
			await queryClient.invalidateQueries({ queryKey: usersQuery.queryKey });
		},
	});
	const problem = create.error instanceof ApiProblem ? create.error : null;

	function submit(event: FormEvent) {
		event.preventDefault();
		create.mutate();
	}

	return (
		<form
			onSubmit={submit}
			noValidate
			className="flex flex-col gap-4 border border-rule bg-paper-raised p-5"
			aria-labelledby="nuevo-usuario"
		>
			<h2 id="nuevo-usuario" className="text-lg font-semibold">
				Nuevo usuario
			</h2>
			<Field
				label="Nombre completo"
				value={fullName}
				onChange={(e) => setFullName(e.target.value)}
				error={problem?.fieldError("fullName")}
			/>
			<Field
				label="Usuario (opcional)"
				value={username}
				onChange={(e) => setUsername(e.target.value)}
				hint="Si lo deja vacío se genera como nombre.apellido."
				error={problem?.fieldError("username")}
				autoCapitalize="none"
				spellCheck={false}
			/>
			<Field
				label="Cargo (opcional)"
				value={jobTitle}
				onChange={(e) => setJobTitle(e.target.value)}
			/>
			<fieldset className="flex flex-col gap-2">
				<legend className="mb-1 text-sm font-semibold">Roles</legend>
				<div className="grid gap-1 sm:grid-cols-2">
					{ROLES.map((role) => (
						<label key={role} className="flex min-h-9 items-center gap-2 text-sm">
							<input
								type="checkbox"
								className="size-4 accent-brand"
								checked={roles.includes(role)}
								onChange={(e) =>
									setRoles(e.target.checked ? [...roles, role] : roles.filter((r) => r !== role))
								}
							/>
							{ROLE_LABELS[role]}
						</label>
					))}
				</div>
				{problem?.fieldError("roles") && (
					<p className="text-xs font-semibold text-fail">{problem.fieldError("roles")}</p>
				)}
			</fieldset>
			<p className="text-xs text-graphite">
				La contraseña temporal se genera automáticamente. El alcance por sede o servicio se asigna
				en la Fase 1, con el catálogo.
			</p>
			{problem && !problem.problem.errors && (
				<Message tone="fail" title={problem.problem.title}>
					{problem.problem.detail}
				</Message>
			)}
			<Button type="submit" icon={<UserPlusIcon size={16} />} disabled={create.isPending}>
				{create.isPending ? "Creando…" : "Crear usuario"}
			</Button>
		</form>
	);
}

/** Administración de usuarios y credenciales (solo Administrador). */
export function AdminUsersPage() {
	const session = useSession();
	const { data: users, error, isPending } = useQuery(usersQuery);
	const [credential, setCredential] = useState<{ username: string; password: string } | null>(null);

	const reset = useMutation({
		mutationFn: (user: AdminUser) =>
			api<{ temporaryPassword: string }>(`/admin/users/${user.id}/password`, {
				method: "POST",
				body: {},
			}).then((r) => ({
				username: user.username,
				password: r.temporaryPassword,
			})),
		onSuccess: async (data) => {
			setCredential(data);
			await queryClient.invalidateQueries({ queryKey: usersQuery.queryKey });
		},
	});
	const toggle = useMutation({
		mutationFn: (user: AdminUser) =>
			api(`/admin/users/${user.id}`, { method: "PATCH", body: { active: !user.active } }),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: usersQuery.queryKey }),
	});
	const unlock = useMutation({
		mutationFn: (user: AdminUser) => api(`/admin/users/${user.id}/unlock`, { method: "POST" }),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: usersQuery.queryKey }),
	});
	const actionError = [reset.error, toggle.error, unlock.error].find(
		(e) => e instanceof ApiProblem,
	) as ApiProblem | undefined;

	return (
		<>
			<PageHeader title="Usuarios" eyebrow="Administración">
				Cree cuentas, restablezca contraseñas y active o desactive el acceso. Cada cambio queda en
				la bitácora de auditoría.
			</PageHeader>
			<div className="grid items-start gap-8 px-4 py-6 md:px-8 2xl:grid-cols-[1fr_22rem]">
				<div className="flex min-w-0 flex-col gap-4">
					{credential && <OneTimeCredential {...credential} onClose={() => setCredential(null)} />}
					{actionError && (
						<Message tone="fail" title={actionError.problem.title}>
							{actionError.problem.detail}
						</Message>
					)}
					{error && (
						<Message tone="fail" title="No se pudo cargar la lista de usuarios">
							{error instanceof ApiProblem ? error.problem.detail : "Intente de nuevo."}
						</Message>
					)}
					{isPending && <p className="text-sm text-graphite">Cargando usuarios…</p>}
					{users && users.length === 0 && (
						<EmptyState title="Aún no hay usuarios">
							Cree el primer usuario con el formulario.
						</EmptyState>
					)}
					{users && users.length > 0 && (
						<div className="overflow-x-auto border-t border-ink">
							<table className="w-full min-w-[52rem] border-collapse text-sm">
								<caption className="sr-only">Usuarios de la aplicación</caption>
								<thead>
									<tr className="border-b border-rule text-left">
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Persona
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Usuario
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Roles
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Estado
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Último ingreso
										</th>
										<th scope="col" className="eyebrow py-2.5 text-right font-semibold">
											Acciones
										</th>
									</tr>
								</thead>
								<tbody>
									{users.map((u) => {
										const locked = u.lockedUntil !== null && Date.parse(u.lockedUntil) > Date.now();
										return (
											<tr key={u.id} className="border-b border-rule align-middle">
												<td className="py-2.5 pr-4">
													<p className="font-semibold">{u.fullName}</p>
													{u.jobTitle && <p className="text-xs text-graphite">{u.jobTitle}</p>}
												</td>
												<td className="pr-4 font-mono">{u.username}</td>
												<td className="pr-4 text-xs">
													{u.roles.map((g) => ROLE_LABELS[g.role]).join(", ")}
												</td>
												<td className="pr-4 text-xs">
													{!u.active ? (
														<span className="font-semibold text-graphite">Inactivo</span>
													) : locked ? (
														<span className="font-semibold text-fail">Bloqueado</span>
													) : u.mustChangePassword ? (
														<span className="text-caution">Contraseña temporal</span>
													) : (
														<span className="text-ok">Activo</span>
													)}
												</td>
												<td className="pr-4 font-mono text-xs text-graphite">
													{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "—"}
												</td>
												<td className="py-2 text-right">
													<div className="flex justify-end gap-1">
														{locked && (
															<Button
																variant="quiet"
																icon={<LockOpenIcon size={16} />}
																onClick={() => unlock.mutate(u)}
															>
																Desbloquear
															</Button>
														)}
														<Button
															variant="quiet"
															icon={<KeyIcon size={16} />}
															onClick={() => reset.mutate(u)}
															aria-label={`Restablecer contraseña de ${u.fullName}`}
														>
															Restablecer
														</Button>
														{u.id !== session.id && (
															<Button
																variant="quiet"
																onClick={() => toggle.mutate(u)}
																aria-label={`${u.active ? "Desactivar" : "Activar"} a ${u.fullName}`}
															>
																{u.active ? "Desactivar" : "Activar"}
															</Button>
														)}
													</div>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					)}
				</div>
				<CreateUserForm
					onCreated={(username, password) => {
						if (password) setCredential({ username, password });
					}}
				/>
			</div>
		</>
	);
}
