import { QuestionIcon } from "@phosphor-icons/react";
import type { Ref } from "react";
import { Button } from "../ui/Button.tsx";

/** Junto al título: abre o cierra la explicación del módulo. */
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
		<Button
			ref={ref}
			variant="quiet"
			aria-expanded={open}
			icon={<QuestionIcon size={18} />}
			className="max-lg:-ml-3"
			onClick={onClick}
		>
			¿Cómo funciona?
		</Button>
	);
}
