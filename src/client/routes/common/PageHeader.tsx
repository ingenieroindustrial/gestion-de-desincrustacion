import { type ReactNode, Suspense } from "react";
import { lazyNamed } from "../../app/lazy.tsx";
import { type GuideKey, MODULE_POSE } from "../../mascot/guide-state.ts";
import { GuideButton } from "../../mascot/GuideButton.tsx";
import { Zero } from "../../mascot/Zero.tsx";
import { useGuide } from "../../mascot/useGuide.ts";

const GuideCard = lazyNamed(() => import("../../mascot/GuideCard.tsx"), "GuideCard");

/** Encabezado de página directo sobre el fondo con luz: título, contexto y acciones a la derecha
 * (debajo, a lo ancho y todas iguales, en teléfono y tableta). Con `guide`, Zero explica el
 * módulo (ADR 0040). */
export function PageHeader({
	title,
	eyebrow,
	actions,
	children,
	guide,
}: {
	title: string;
	eyebrow?: string | undefined;
	actions?: ReactNode;
	children?: ReactNode;
	guide?: GuideKey;
}) {
	const zero = useGuide(guide);
	return (
		<>
			<header className="flex flex-wrap items-end gap-x-4 gap-y-4 px-4 pt-6 pb-2 md:px-8 md:pt-8 lg:gap-x-6 print:hidden">
				{/* Con la explicación abierta, Zero está en ella: nunca hay dos en pantalla. */}
				{guide && !zero.open && (
					<Zero
						pose={MODULE_POSE[guide]}
						className="order-1 h-28 self-end sm:h-32 lg:order-none lg:h-36"
					/>
				)}
				<div className="flex min-w-0 flex-1 flex-col gap-1 lg:basis-80">
					{eyebrow && <p className="eyebrow">{eyebrow}</p>}
					<div className="flex flex-wrap items-center gap-x-3">
						<h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
						{guide && (
							<GuideButton ref={zero.button} open={zero.open !== null} onClick={zero.toggle} />
						)}
					</div>
					{children && <div className="max-w-prose text-sm text-graphite">{children}</div>}
				</div>
				{actions && (
					<div className="controls order-2 flex flex-wrap items-center gap-2 lg:max-w-full">
						{actions}
					</div>
				)}
			</header>
			{guide && zero.open && (
				<Suspense fallback={null}>
					<div className="px-4 pt-3 pb-2 md:px-8 print:hidden">
						<GuideCard
							guide={guide}
							focusOnOpen={zero.open === "asked"}
							onClose={zero.close}
							onMute={zero.open === "auto" ? zero.mute : undefined}
						/>
					</div>
				</Suspense>
			)}
		</>
	);
}
