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
import { LegalFooter } from "./LegalFooter.tsx";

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
 * en teléfono y tableta (ADR 0037), en el orden de `mobile` (ADR 0041).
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
					className="inline-flex min-h-10 items-center gap-2 rounded-sm px-2 text-sm text-ink no-underline transition-colors hover:bg-highlight/60"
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
				<div className="flex min-w-0 flex-1 flex-col">
					<main id="contenido" className="min-w-0 pb-6">
						<ScreenSuspense>
							<Outlet />
						</ScreenSuspense>
					</main>
					<LegalFooter link />
				</div>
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
			className="glass sticky top-22 ml-4 mt-4 hidden w-60 shrink-0 self-start lg:block print:hidden"
		>
			<ul ref={list} className="relative flex flex-col gap-1 p-2">
				{mark && (
					<li
						aria-hidden="true"
						role="presentation"
						className="drop absolute inset-x-2 top-0 rounded-md transition-[transform,height] duration-300 ease-(--ease-settle) before:absolute before:inset-y-2.5 before:left-1 before:w-1 before:rounded-full before:bg-brand"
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
										: "text-ink/85 hover:bg-highlight/50 hover:text-ink",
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
	"relative flex min-h-15 w-full rounded-md flex-col items-center justify-center gap-1 px-1 text-2xs font-semibold whitespace-nowrap no-underline transition-colors duration-(--duration-base)";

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
	return (
		<nav
			aria-label="Principal"
			className="dock dock-bottom sticky bottom-0 z-20 px-2 pt-3 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:px-4 lg:hidden print:hidden"
		>
			<div className="glass p-1">
				{open && (
					<ul
						id={panelId}
						className="rise mb-1 grid grid-cols-2 gap-1 border-b border-rule pb-1 [&>li:last-child:nth-child(odd)]:col-span-2"
					>
						{rest.map((item) => {
							const Icon = ICONS[item.icon];
							const on = isActive(pathname, item.to);
							return (
								<li key={item.to}>
									<Link
										to={item.to}
										aria-current={on ? "page" : undefined}
										className={cx(
											"flex min-h-14 items-center gap-3 rounded-md px-4 text-sm font-semibold no-underline",
											on ? "drop text-ink" : "border border-transparent text-ink/85",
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
							<li key={item.to} className="min-w-0 flex-auto">
								<Link
									to={item.to}
									aria-current={on ? "page" : undefined}
									className={cx(
										tabClasses,
										on ? "drop text-ink" : "border border-transparent text-ink/85",
									)}
								>
									<Icon aria-hidden size={26} weight={on ? "fill" : "regular"} />
									{item.short}
								</Link>
							</li>
						);
					})}
					{overflow && (
						<li className="min-w-0 flex-auto">
							<button
								type="button"
								aria-expanded={open}
								aria-controls={panelId}
								onClick={() => setOpen((v) => !v)}
								className={cx(
									tabClasses,
									"cursor-pointer",
									open || restActive ? "drop text-ink" : "border border-transparent text-ink/85",
								)}
							>
								<DotsThreeOutlineIcon aria-hidden size={26} />
								Más
							</button>
						</li>
					)}
				</ul>
			</div>
		</nav>
	);
}
