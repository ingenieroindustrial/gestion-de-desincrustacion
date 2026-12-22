import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { sessionQuery } from "../auth/session.ts";
import { type GuideKey, markGuideSeen, setGuideAuto, shouldAutoOpen } from "./guide-state.ts";

/** `auto`: apareció sola en la primera visita al módulo. `asked`: la abrió la persona. */
export type GuideOpen = "auto" | "asked" | null;

/** Cuándo se ve la explicación de Zero en un módulo (ADR 0040). */
export function useGuide(guide: GuideKey | undefined) {
	const userId = useQuery({ ...sessionQuery, enabled: false }).data?.id;
	const button = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState<GuideOpen>(() =>
		guide && userId && shouldAutoOpen(userId, guide) ? "auto" : null,
	);
	// Basta con que aparezca una vez: si la persona sigue de largo, no insiste.
	useEffect(() => {
		if (open && guide && userId) markGuideSeen(userId, guide);
	}, [open, guide, userId]);
	const close = () => {
		setOpen(null);
		button.current?.focus({ preventScroll: true });
	};
	return {
		open,
		button,
		close,
		toggle: () => setOpen((current) => (current ? null : "asked")),
		mute: () => {
			if (userId) setGuideAuto(userId, false);
			close();
		},
	};
}
