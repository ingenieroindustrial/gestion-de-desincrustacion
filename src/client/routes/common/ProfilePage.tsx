import { KeyIcon, SignOutIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { ACTIVE_ROLES, ROLE_LABELS } from "../../../shared/auth/roles.ts";
import { useSession } from "../../auth/session.ts";
import { useSignOut } from "../../shell/Shell.tsx";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { GuidePreference } from "../../mascot/GuidePreference.tsx";
import { PageHeader } from "./PageHeader.tsx";
import { NotificationPreferences } from "../notifications/NotificationPreferences.tsx";

export function ProfilePage() {
	const session = useSession();
	const signOut = useSignOut();
	// Los roles retirados (ADR 0028) solo se nombran si la persona no tiene otro.
	const current = session.roles.filter((g) => ACTIVE_ROLES.some((r) => r === g.role));
	const shown = current.length > 0 ? current : session.roles;
	return (
		<>
			<PageHeader title={session.fullName} eyebrow="Perfil" />
			<div className="flex lg:max-w-xl flex-col gap-6 px-4 py-6 md:px-8">
				<dl className="grid grid-cols-[8rem_1fr] gap-y-3 text-sm">
					<dt className="text-graphite">Usuario</dt>
					<dd className="font-mono">{session.username}</dd>
					<dt className="text-graphite">Roles</dt>
					<dd>
						<ul className="flex flex-col gap-1">
							{shown.map((g) => (
								<li key={`${g.role}-${g.siteId ?? ""}-${g.unitId ?? ""}`}>
									{ROLE_LABELS[g.role]}
									{(g.siteId || g.unitId) && (
										<span className="text-graphite"> · alcance limitado</span>
									)}
								</li>
							))}
						</ul>
					</dd>
				</dl>
				<div className="flex flex-col gap-3 sm:flex-row">
					<Link to="/cambiar-contrasena" className={`${buttonClasses("secondary", "field")} gap-3`}>
						<KeyIcon aria-hidden size={22} />
						Cambiar contraseña
					</Link>
					<Button size="field" variant="danger" icon={<SignOutIcon size={22} />} onClick={signOut}>
						Salir
					</Button>
				</div>
				<GuidePreference userId={session.id} />
				<NotificationPreferences />
			</div>
		</>
	);
}
