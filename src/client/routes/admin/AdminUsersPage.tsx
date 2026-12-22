import {
	ArrowsClockwiseIcon,
	CopyIcon,
	KeyIcon,
	LockOpenIcon,
	UserPlusIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { generatePassword } from "../../../shared/auth/credentials.ts";
import { ACTIVE_ROLES, type Role, ROLE_LABELS } from "../../../shared/auth/roles.ts";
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

interface Credential {
	username: string;
	password: string;
	mustChangePassword: boolean;
}

/**
 * Contraseña recién asignada. Se guarda como hash, así que solo se ve aquí;
 * si se pierde, el Administrador asigna otra (ADR 0016).
 */
function AssignedCredential({
	username,
	password,
	mustChangePassword,
	onClose,
}: Credential & { onClose: () => void }) {
	const [copied, setCopied] = useState(false);
	return (
		<Message tone="ok" title={`Credenciales de ${username}`}>
			<p>
				Entrégalas a la persona.{" "}
				{mustChangePassword
					? "Deberá cambiar la contraseña al ingresar."
					: "Podrá ingresar con esta contraseña sin cambiarla."}{" "}
				Después de cerrar este aviso no se puede volver a consultar, pero puedes asignar otra cuando
				quieras.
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

/** Contraseña que escribe o genera el Administrador, y si debe cambiarse al ingresar. */
function PasswordChoice({
	password,
	onPassword,
	mustChange,
	onMustChange,
	error,
}: {
	password: string;
	onPassword: (value: string) => void;
	mustChange: boolean;
	onMustChange: (value: boolean) => void;
	error: string | undefined;
}) {
	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-start gap-2">
				<Field
					className="flex-1"
					label="Contraseña"
					value={password}
					onChange={(e) => onPassword(e.target.value)}
					hint="Escríbela o genérala. Si la dejas vacía, se genera al guardar."
					error={error}
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
				/>
				<Button
					variant="secondary"
					icon={<ArrowsClockwiseIcon size={16} />}
					onClick={() => onPassword(generatePassword())}
					className="mt-[1.625rem] shrink-0"
				>
					Generar
				</Button>
			</div>
			<label className="flex min-h-9 items-center gap-2 text-sm">
				<input
					type="checkbox"
					className="size-4 accent-brand"
					checked={mustChange}
					onChange={(e) => onMustChange(e.target.checked)}
				/>
				Pedir que la cambie en el primer ingreso
			</label>
		</div>
	);
}

function CreateUserForm({ onCreated }: { onCreated: (credential: Credential) => void }) {
	const [fullName, setFullName] = useState("");
	const [username, setUsername] = useState("");
	const [jobTitle, setJobTitle] = useState("");
	const [roles, setRoles] = useState<Role[]>(["biomedical"]);
	const [password, setPassword] = useState("");
	const [mustChange, setMustChange] = useState(true);

	const create = useMutation({
		mutationFn: () =>
			api<{ user: AdminUser; password: string }>("/admin/users", {
				method: "POST",
				body: {
					fullName,
					...(username.trim() ? { username } : {}),
					...(jobTitle.trim() ? { jobTitle } : {}),
					roles: roles.map((role) => ({ role })),
					...(password ? { password } : {}),
					mustChangePassword: mustChange,
				},
			}),
		onSuccess: async (data) => {
			onCreated({
				username: data.user.username,
				password: data.password,
				mustChangePassword: data.user.mustChangePassword,
			});
			setPassword("");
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
			className="surface flex flex-col gap-4 p-5"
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
				hint="Si lo dejas vacío se genera como nombre.apellido."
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
					{ACTIVE_ROLES.map((role) => (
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
			<PasswordChoice
				password={password}
				onPassword={setPassword}
				mustChange={mustChange}
				onMustChange={setMustChange}
				error={problem?.fieldError("password")}
			/>
			<p className="text-xs text-graphite">
				El alcance por sede o servicio se asigna en la Fase 1, con el catálogo.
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

/** Asignar una contraseña nueva a una cuenta existente. */
function ResetPasswordPanel({
	user,
	onDone,
	onCancel,
}: {
	user: AdminUser;
	onDone: (credential: Credential) => void;
	onCancel: () => void;
}) {
	const [password, setPassword] = useState("");
	const [mustChange, setMustChange] = useState(true);
	const save = useMutation({
		mutationFn: () =>
			api<{ password: string; mustChangePassword: boolean }>(`/admin/users/${user.id}/password`, {
				method: "POST",
				body: { ...(password ? { password } : {}), mustChangePassword: mustChange },
			}),
		onSuccess: async (data) => {
			onDone({ username: user.username, ...data });
			await queryClient.invalidateQueries({ queryKey: usersQuery.queryKey });
		},
	});
	const problem = save.error instanceof ApiProblem ? save.error : null;
	return (
		<form
			className="surface flex flex-col gap-4 p-5"
			aria-labelledby="asignar-contrasena"
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<div>
				<h2 id="asignar-contrasena" className="text-lg font-semibold">
					Asignar contraseña a {user.fullName}
				</h2>
				<p className="text-sm text-graphite">
					Sus sesiones abiertas se cierran y la cuenta se desbloquea.
				</p>
			</div>
			<PasswordChoice
				password={password}
				onPassword={setPassword}
				mustChange={mustChange}
				onMustChange={setMustChange}
				error={problem?.fieldError("password")}
			/>
			{problem && !problem.problem.errors && (
				<Message tone="fail" title={problem.problem.title}>
					{problem.problem.detail}
				</Message>
			)}
			<div className="flex gap-2">
				<Button type="submit" icon={<KeyIcon size={16} />} disabled={save.isPending}>
					{save.isPending ? "Guardando…" : "Guardar contraseña"}
				</Button>
				<Button variant="quiet" onClick={onCancel}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}

/** Administración de usuarios y credenciales (solo Administrador). */
export function AdminUsersPage() {
	const session = useSession();
	const { data: users, error, isPending } = useQuery(usersQuery);
	const [credential, setCredential] = useState<Credential | null>(null);
	const [resetting, setResetting] = useState<AdminUser | null>(null);
	const toggle = useMutation({
		mutationFn: (user: AdminUser) =>
			api(`/admin/users/${user.id}`, { method: "PATCH", body: { active: !user.active } }),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: usersQuery.queryKey }),
	});
	const unlock = useMutation({
		mutationFn: (user: AdminUser) => api(`/admin/users/${user.id}/unlock`, { method: "POST" }),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: usersQuery.queryKey }),
	});
	const actionError = [toggle.error, unlock.error].find((e) => e instanceof ApiProblem) as
		| ApiProblem
		| undefined;

	return (
		<>
			<PageHeader guide="users" title="Usuarios" eyebrow="Administración">
				Crea cuentas, asigna contraseñas y activa o desactiva el acceso. Cada cambio queda en la
				bitácora de auditoría, sin la contraseña.
			</PageHeader>
			<div className="grid items-start gap-8 px-4 py-6 md:px-8 2xl:grid-cols-[1fr_22rem]">
				<div className="flex min-w-0 flex-col gap-4">
					{credential && <AssignedCredential {...credential} onClose={() => setCredential(null)} />}
					{resetting && (
						<ResetPasswordPanel
							key={resetting.id}
							user={resetting}
							onCancel={() => setResetting(null)}
							onDone={(data) => {
								setResetting(null);
								setCredential(data);
							}}
						/>
					)}
					{actionError && (
						<Message tone="fail" title={actionError.problem.title}>
							{actionError.problem.detail}
						</Message>
					)}
					{error && (
						<Message tone="fail" title="No se pudo cargar la lista de usuarios">
							{error instanceof ApiProblem ? error.problem.detail : "Intenta de nuevo."}
						</Message>
					)}
					{isPending && <p className="text-sm text-graphite">Cargando usuarios…</p>}
					{users && users.length === 0 && (
						<EmptyState title="Aún no hay usuarios">
							Crea el primer usuario con el formulario.
						</EmptyState>
					)}
					{users && users.length > 0 && (
						<div
							className="surface table-panel overflow-x-auto"
							tabIndex={0}
							role="region"
							aria-label="Usuarios (desplazable)"
						>
							<table className="stack w-full border-collapse text-sm lg:min-w-[52rem]">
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
												<td data-label="Usuario" className="pr-4 font-mono">
													{u.username}
												</td>
												<td data-label="Roles" className="pr-4 text-xs">
													{u.roles.map((g) => ROLE_LABELS[g.role]).join(", ")}
												</td>
												<td data-label="Estado" className="pr-4 text-xs">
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
												<td
													data-label="Último ingreso"
													className="pr-4 font-mono text-xs text-graphite"
												>
													{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "—"}
												</td>
												<td className="py-2 text-right">
													<div className="controls flex justify-end gap-1">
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
															onClick={() => {
																setCredential(null);
																setResetting(u);
															}}
															aria-label={`Asignar contraseña a ${u.fullName}`}
														>
															Contraseña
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
				<CreateUserForm onCreated={setCredential} />
			</div>
		</>
	);
}
