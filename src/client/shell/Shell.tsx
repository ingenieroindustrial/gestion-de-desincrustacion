import { ScreenSuspense } from "../app/lazy.tsx";
import { cx } from "../ui/cx.ts";
import {
	BookOpenIcon,
	CalendarDotsIcon,
	ChartLineIcon,
	ClipboardTextIcon,
	DotsThreeOutlineIcon,
	FileTextIcon,
	GearSixIcon,
	HandshakeIcon,
	ListChecksIcon,
	ListMagnifyingGlassIcon,
	PaperPlaneTiltIcon,
	SignatureIcon,
	SignOutIcon,
	StethoscopeIcon,
	UserCircleIcon,
	UsersThreeIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { type ComponentType, useEffect, useId, useState } from "react";
import { startOutboxSync } from "../offline/outbox.ts";
import { type NavIcon, navFor, ROLE_LABELS, shellFor } from "../../shared/auth/roles.ts";
import { logout, rolesOf, useSession } from "../auth/session.ts";
import { AppBar } from "../ui/AppBar.tsx";
import { Button } from "../ui/Button.tsx";
import { NotificationBell } from "../routes/notifications/NotificationBell.tsx";

const ICONS: Record<
	NavIcon,
	ComponentType<{ size?: number; weight?: "regular" | "fill"; "aria-hidden"?: boolean }>
> = {
	dashboard: ChartLineIcon,
	calendar: CalendarDotsIcon,
	orders: ClipboardTextIcon,
	catalog: BookOpenIcon,
	reports: FileTextIcon,
	users: UsersThreeIcon,
	settings: GearSixIcon,
	requests: PaperPlaneTiltIcon,
	shift: ListChecksIcon,
	biomed: StethoscopeIcon,
	handover: HandshakeIcon,
	followUp: ListMagnifyingGlassIcon,
	profile: UserCircleIcon,
	signature: SignatureIcon,
};

function useSignOut() {
	const navigate = useNavigate();
	return async () => {
		await logout();
		await navigate({ to: "/ingresar" });
	};
}

/** Escritorio: navegación lateral densa, pensada para teclado (§5.7). */
function DeskShell() {
	const session = useSession();
	const roles = rolesOf(session);
	const signOut = useSignOut();
	const nav = navFor(roles);
	const client = useQueryClient();
	const fieldWork = roles.includes("biomedical");
	// Si también registra en campo, la cola sin conexión se envía al volver la señal (§4.3).
	useEffect(() => (fieldWork ? startOutboxSync(client) : undefined), [client, fieldWork]);
	// El Administrador actúa con todos los roles (ADR 0026); la barra muestra solo su cargo.
	const context = roles.includes("admin")
		? ROLE_LABELS.admin
		: roles.map((r) => ROLE_LABELS[r]).join(" · ");

	return (
		<div className="flex min-h-dvh flex-col">
			<a
				href="#contenido"
				className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-paper-raised focus:p-2"
			>
				Saltar al contenido
			</a>
			<AppBar glass context={context}>
				<NotificationBell />
				<span className="hidden text-sm md:inline">{session.fullName}</span>
				<Button variant="secondary" icon={<SignOutIcon size={16} />} onClick={signOut}>
					Salir
				</Button>
			</AppBar>
			<div className="flex flex-1">
				<nav
					aria-label="Principal"
					className="hidden w-56 shrink-0 border-r border-rule bg-paper-raised md:block"
				>
					<ul className="sticky top-16 flex flex-col gap-px py-3">
						{nav.map((item) => {
							const Icon = ICONS[item.icon];
							return (
								<li key={item.to}>
									<Link
										to={item.to}
										className="mx-2 flex min-h-10 items-center gap-3 rounded-sm px-3 text-sm text-graphite no-underline hover:bg-paper-sunk hover:text-ink"
										activeProps={{
											className: "bg-highlight font-semibold text-ink hover:bg-highlight",
											"aria-current": "page",
										}}
									>
										<Icon aria-hidden size={20} />
										<span className="flex-1">{item.label}</span>
										{item.phase > 0 && (
											<span className="font-mono text-2xs text-graphite">F{item.phase}</span>
										)}
									</Link>
								</li>
							);
						})}
					</ul>
				</nav>
				<main id="contenido" className="min-w-0 flex-1">
					<ScreenSuspense>
						<Outlet />
					</ScreenSuspense>
				</main>
			</div>
			{/* En pantallas angostas, la navegación de escritorio pasa abajo. */}
			<BottomNav items={nav} className="md:hidden" />
		</div>
	);
}

/** Más de cinco destinos no caben legibles en 390 px: los cuatro primeros y «Más». */
const BOTTOM_VISIBLE = 4;

const tabClasses =
	"flex min-h-16 w-full flex-col items-center justify-center gap-1 px-2 text-xs font-semibold whitespace-nowrap text-graphite no-underline";

function BottomNav({ items, className }: { items: ReturnType<typeof navFor>; className?: string }) {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const [open, setOpen] = useState(false);
	const panelId = useId();
	useEffect(() => setOpen(false), [pathname]);
	const overflow = items.length > BOTTOM_VISIBLE + 1;
	const visible = overflow ? items.slice(0, BOTTOM_VISIBLE) : items;
	const rest = overflow ? items.slice(BOTTOM_VISIBLE) : [];
	const restActive = rest.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));
	return (
		<nav
			aria-label="Principal"
			className={`sticky bottom-0 z-10 border-t border-rule bg-paper-raised pb-[env(safe-area-inset-bottom)] ${className ?? ""}`}
		>
			{open && (
				<ul
					id={panelId}
					className="grid grid-cols-2 gap-px border-b border-rule bg-rule [&>li:last-child:nth-child(odd)]:col-span-2"
				>
					{rest.map((item) => {
						const Icon = ICONS[item.icon];
						return (
							<li key={item.to} className="bg-paper-raised">
								<Link
									to={item.to}
									className="flex min-h-14 items-center gap-3 px-4 text-sm font-semibold text-graphite no-underline"
									activeProps={{ className: "text-ink bg-highlight", "aria-current": "page" }}
								>
									<Icon aria-hidden size={22} />
									{item.label}
								</Link>
							</li>
						);
					})}
				</ul>
			)}
			<ul className="flex">
				{visible.map((item) => {
					const Icon = ICONS[item.icon];
					return (
						<li key={item.to} className="flex-1">
							<Link
								to={item.to}
								activeOptions={{ exact: item.to === "/campo" }}
								className={tabClasses}
								activeProps={{ className: "text-ink bg-highlight", "aria-current": "page" }}
							>
								<Icon aria-hidden size={26} />
								{item.label}
							</Link>
						</li>
					);
				})}
				{overflow && (
					<li className="flex-1">
						<button
							type="button"
							aria-expanded={open}
							aria-controls={panelId}
							onClick={() => setOpen((v) => !v)}
							className={cx(
								tabClasses,
								"cursor-pointer",
								(open || restActive) && "bg-highlight text-ink",
							)}
						>
							<DotsThreeOutlineIcon aria-hidden size={26} />
							Más
						</button>
					</li>
				)}
			</ul>
		</nav>
	);
}

/**
 * Campo: teléfono o tablet con guantes. Navegación abajo, en la zona del
 * pulgar, con objetivos de 64 px (§5.7).
 */
function FieldShell() {
	const session = useSession();
	const nav = navFor(rolesOf(session));
	const client = useQueryClient();
	// La cola sin conexión se envía al volver la señal (§4.3).
	useEffect(() => startOutboxSync(client), [client]);
	return (
		<div className="flex min-h-dvh flex-col">
			<AppBar context={session.fullName}>
				<NotificationBell size="field" />
			</AppBar>
			<main id="contenido" className="flex-1">
				<ScreenSuspense>
					<Outlet />
				</ScreenSuspense>
			</main>
			<BottomNav items={nav} />
		</div>
	);
}

export function Shell() {
	const session = useSession();
	return shellFor(rolesOf(session)) === "field" ? <FieldShell /> : <DeskShell />;
}

export { useSignOut };
