import {
	BookOpenIcon,
	CalendarDotsIcon,
	ChartLineIcon,
	ClipboardTextIcon,
	DotsThreeOutlineIcon,
	FileTextIcon,
	GearSixIcon,
	ListChecksIcon,
	NotePencilIcon,
	SignOutIcon,
	UserCircleIcon,
	UsersThreeIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
	type ComponentType,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { type NavIcon, type NavItem, navFor, ROLE_LABELS } from "../../shared/auth/roles.ts";
import { ScreenSuspense } from "../app/lazy.tsx";
import { logout, rolesOf, useSession } from "../auth/session.ts";
import { startOutboxSync } from "../offline/outbox.ts";
import { NotificationBell } from "../routes/notifications/NotificationBell.tsx";
import { AppBar } from "../ui/AppBar.tsx";
import { Button } from "../ui/Button.tsx";
import { cx } from "../ui/cx.ts";

const ICONS: Record<
	NavIcon,
	ComponentType<{ size?: number; weight?: "regular" | "fill"; "aria-hidden"?: boolean }>
> = {
	dashboard: ChartLineIcon,
	calendar: CalendarDotsIcon,
	orders: ClipboardTextIcon,
	followUp: ListChecksIcon,
	round: NotePencilIcon,
	catalog: BookOpenIcon,
	reports: FileTextIcon,
	users: UsersThreeIcon,
	settings: GearSixIcon,
	profile: UserCircleIcon,
};

export function useSignOut() {
	const navigate = useNavigate();
	return async () => {
		await logout();
		await navigate({ to: "/ingresar" });
	};
}

const isActive = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

/**
 * Una sola estructura para todos (ADR 0028): menú lateral en escritorio y barra inferior
 * en el teléfono, con Seguimiento y Ronda primero.
 */
export function Shell() {
	const session = useSession();
	const roles = rolesOf(session);
	const signOut = useSignOut();
	const nav = navFor(roles);
	const client = useQueryClient();
	// Lo registrado sin conexión se envía al volver la señal (§4.3).
	useEffect(() => startOutboxSync(client), [client]);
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
				<Link
					to="/perfil"
					className="inline-flex min-h-10 items-center gap-2 rounded-sm px-2 text-sm text-ink no-underline transition-colors hover:bg-paper-sunk"
				>
					<UserCircleIcon aria-hidden="true" size={22} />
					<span className="max-md:sr-only">{session.fullName}</span>
				</Link>
				<Button
					variant="secondary"
					className="max-md:hidden"
					icon={<SignOutIcon size={16} />}
					onClick={signOut}
				>
					Salir
				</Button>
			</AppBar>
			<div className="flex flex-1">
				<SideNav items={nav} />
				<main id="contenido" className="min-w-0 flex-1 pb-6">
					<ScreenSuspense>
						<Outlet />
					</ScreenSuspense>
				</main>
			</div>
			<BottomNav items={nav} />
		</div>
	);
}

/** Menú lateral: la marca de sección se desliza hasta la opción elegida. */
function SideNav({ items }: { items: NavItem[] }) {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const list = useRef<HTMLUListElement>(null);
	const [mark, setMark] = useState<{ y: number; h: number } | null>(null);
	useLayoutEffect(() => {
		const on = list.current?.querySelector<HTMLElement>('[aria-current="page"]')?.parentElement;
		setMark(on ? { y: on.offsetTop, h: on.offsetHeight } : null);
	}, [pathname, items.length]);
	return (
		<nav
			aria-label="Principal"
			className="hidden w-60 shrink-0 border-r border-rule bg-paper-raised md:block print:hidden"
		>
			<ul ref={list} className="sticky top-16 relative flex flex-col gap-1 px-2 py-4">
				{mark && (
					<li
						aria-hidden="true"
						role="presentation"
						className="absolute inset-x-2 top-0 rounded-md bg-highlight transition-[transform,height] duration-300 ease-(--ease-settle) before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-brand"
						style={{ transform: `translateY(${mark.y}px)`, height: mark.h }}
					/>
				)}
				{items.map((item) => {
					const Icon = ICONS[item.icon];
					const on = isActive(pathname, item.to);
					return (
						<li key={item.to} className="relative">
							<Link
								to={item.to}
								aria-current={on ? "page" : undefined}
								className={cx(
									"group flex min-h-11 items-center gap-3 rounded-md py-2 pr-2 pl-4 text-sm leading-tight no-underline transition-colors duration-(--duration-base)",
									on
										? "font-semibold text-ink"
										: "text-graphite hover:bg-paper-sunk hover:text-ink",
								)}
							>
								<span className="shrink-0 transition-transform duration-(--duration-base) ease-(--ease-settle) group-hover:scale-110">
									<Icon aria-hidden size={20} weight={on ? "fill" : "regular"} />
								</span>
								{item.label}
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}

/** Más de cinco destinos no caben legibles en 390 px: los cuatro primeros y «Más». */
const BOTTOM_VISIBLE = 4;

const tabClasses =
	"relative flex min-h-16 w-full flex-col items-center justify-center gap-1 px-1 text-2xs font-semibold whitespace-nowrap no-underline transition-colors duration-(--duration-base)";

function BottomNav({ items }: { items: NavItem[] }) {
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const [open, setOpen] = useState(false);
	const panelId = useId();
	useEffect(() => setOpen(false), [pathname]);
	const ordered = useMemo(() => [...items].sort((a, b) => a.mobile - b.mobile), [items]);
	const overflow = ordered.length > BOTTOM_VISIBLE + 1;
	const visible = overflow ? ordered.slice(0, BOTTOM_VISIBLE) : ordered;
	const rest = overflow ? ordered.slice(BOTTOM_VISIBLE) : [];
	const restActive = rest.some((i) => isActive(pathname, i.to));
	const mark = (
		<span
			aria-hidden="true"
			className="pop absolute top-0 left-1/2 h-1 w-10 -translate-x-1/2 rounded-b-full bg-brand"
		/>
	);
	return (
		<nav
			aria-label="Principal"
			className="sticky bottom-0 z-20 border-t border-rule bg-paper-raised pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
		>
			{open && (
				<ul
					id={panelId}
					className="rise grid grid-cols-2 gap-px border-b border-rule bg-rule [&>li:last-child:nth-child(odd)]:col-span-2"
				>
					{rest.map((item) => {
						const Icon = ICONS[item.icon];
						const on = isActive(pathname, item.to);
						return (
							<li key={item.to} className="bg-paper-raised">
								<Link
									to={item.to}
									aria-current={on ? "page" : undefined}
									className={cx(
										"flex min-h-14 items-center gap-3 px-4 text-sm font-semibold no-underline",
										on ? "bg-highlight text-ink" : "text-graphite",
									)}
								>
									<Icon aria-hidden size={22} />
									{item.short}
								</Link>
							</li>
						);
					})}
				</ul>
			)}
			<ul className="flex">
				{visible.map((item) => {
					const Icon = ICONS[item.icon];
					const on = isActive(pathname, item.to);
					return (
						<li key={item.to} className="min-w-0 flex-1">
							<Link
								to={item.to}
								aria-current={on ? "page" : undefined}
								className={cx(tabClasses, on ? "bg-highlight text-ink" : "text-graphite")}
							>
								{on && mark}
								<Icon aria-hidden size={26} weight={on ? "fill" : "regular"} />
								{item.short}
							</Link>
						</li>
					);
				})}
				{overflow && (
					<li className="min-w-0 flex-1">
						<button
							type="button"
							aria-expanded={open}
							aria-controls={panelId}
							onClick={() => setOpen((v) => !v)}
							className={cx(
								tabClasses,
								"cursor-pointer",
								open || restActive ? "bg-highlight text-ink" : "text-graphite",
							)}
						>
							{restActive && mark}
							<DotsThreeOutlineIcon aria-hidden size={26} />
							Más
						</button>
					</li>
				)}
			</ul>
		</nav>
	);
}
