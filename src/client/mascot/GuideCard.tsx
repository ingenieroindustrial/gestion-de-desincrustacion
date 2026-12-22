import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../ui/Button.tsx";
import type { GuideKey } from "./guide-state.ts";
import { GUIDES, type GuideStep } from "./guides.ts";
import { POSES } from "./poses.ts";
import { Zero } from "./Zero.tsx";

/** Zero explica el módulo paso a paso, en la página y sin tapar nada (ADR 0040). */
export function GuideCard({
	guide,
	focusOnOpen,
	onClose,
	onMute,
}: {
	guide: GuideKey;
	/** Si la abrió la persona, el foco pasa a la explicación. Si apareció sola, no lo mueve. */
	focusOnOpen: boolean;
	onClose: () => void;
	/** Presente cuando apareció sola: ofrece no volver a hacerlo. */
	onMute?: (() => void) | undefined;
}) {
	const steps: readonly GuideStep[] = GUIDES[guide];
	const [index, setIndex] = useState(0);
	const titleId = useId();
	const card = useRef<HTMLElement>(null);
	const step = steps[index] ?? steps[0]!;
	const next = steps[index + 1];
	const last = !next;

	useEffect(() => {
		if (focusOnOpen) card.current?.focus();
	}, [focusOnOpen]);
	// La pose siguiente queda lista para que el cambio no parpadee.
	useEffect(() => {
		if (!next) return;
		for (const src of [POSES[next.pose].body, POSES[next.pose].parts]) new Image().src = src;
	}, [next]);

	return (
		<section
			ref={card}
			tabIndex={-1}
			aria-labelledby={titleId}
			onKeyDown={(e) => {
				if (e.key === "Escape") onClose();
			}}
			className="rise surface relative grid max-w-3xl grid-cols-[auto_minmax(0,1fr)] items-end gap-x-3 p-4 pb-0 sm:gap-x-6 sm:px-6 sm:pt-5"
		>
			<div className="flex w-24 justify-center self-end sm:row-span-2 sm:w-40">
				<Zero pose={step.pose} className="h-32 sm:h-48" />
			</div>
			<div className="flex min-w-0 flex-col gap-1 self-stretch pb-4">
				<div className="flex items-start justify-between gap-2">
					<p className="eyebrow pt-3">
						Zero · {index + 1} de {steps.length}
					</p>
					<button
						type="button"
						onClick={onClose}
						className="-mt-1 -mr-1 inline-flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-sm text-graphite hover:bg-paper-sunk hover:text-ink lg:size-10"
					>
						<XIcon aria-hidden="true" size={20} />
						<span className="sr-only">Cerrar la explicación</span>
					</button>
				</div>
				<div aria-live="polite" className="flex-1">
					<div key={index} className="rise flex flex-col gap-1">
						<h2 id={titleId} className="text-lg font-semibold">
							{step.title}
						</h2>
						<p className="max-w-prose text-graphite">{step.text}</p>
					</div>
				</div>
			</div>
			<div className="flex flex-wrap items-center justify-end gap-2 border-rule py-3 max-sm:col-span-2 max-sm:-mx-4 max-sm:border-t max-sm:px-4 sm:col-start-2 sm:justify-start sm:pt-0 sm:pb-5">
				{index > 0 ? (
					<Button
						variant="quiet"
						className="-ml-3 max-sm:mr-auto"
						icon={<ArrowLeftIcon size={18} />}
						onClick={() => setIndex(index - 1)}
					>
						Anterior
					</Button>
				) : (
					onMute && (
						<Button variant="quiet" className="-ml-3 max-sm:mr-auto" onClick={onMute}>
							No volver a mostrar
						</Button>
					)
				)}
				{last ? (
					<Button icon={<CheckIcon size={18} />} onClick={onClose}>
						Entendido
					</Button>
				) : (
					<Button icon={<ArrowRightIcon size={18} />} onClick={() => setIndex(index + 1)}>
						Siguiente
					</Button>
				)}
			</div>
		</section>
	);
}
