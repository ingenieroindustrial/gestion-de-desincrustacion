import type { Ref } from "react";
import avatarUrl from "./assets/avatar.webp";

/** Zero junto al título: abre o cierra la explicación del módulo. */
export function GuideButton({
	ref,
	open,
	onClick,
}: {
	ref: Ref<HTMLButtonElement>;
	open: boolean;
	onClick: () => void;
}) {
	return (
		<button
			ref={ref}
			type="button"
			aria-expanded={open}
			onClick={onClick}
			className="group inline-flex min-h-12 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-control/80 bg-paper-raised/80 p-1 text-sm font-semibold text-ink shadow-(--shadow-control) transition-colors hover:bg-paper-raised aria-expanded:bg-highlight sm:pr-4 lg:min-h-10"
		>
			<img
				src={avatarUrl}
				alt=""
				width={40}
				height={40}
				className="size-10 rounded-full transition-transform duration-(--duration-base) ease-(--ease-settle) group-hover:scale-110 lg:size-8"
			/>
			<span className="max-sm:sr-only">¿Cómo funciona?</span>
		</button>
	);
}
