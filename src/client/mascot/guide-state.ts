import type { Pose } from "./poses.ts";

/** Módulos con explicación de Zero. El texto vive en `guides.ts`, que se descarga al abrirla. */
export type GuideKey =
	| "dashboard"
	| "schedule"
	| "inventory"
	| "orders"
	| "followUp"
	| "round"
	| "roundReport"
	| "reports"
	| "catalog"
	| "users"
	| "settings";

/** Una pose por módulo, sin repetir (ADR 0041). Las pantallas internas usan la de su módulo. */
export const MODULE_POSE: Record<GuideKey, Pose> = {
	dashboard: "thumbs",
	schedule: "clipboard",
	inventory: "clipboard",
	followUp: "monitor",
	round: "spray",
	roundReport: "spray",
	orders: "squeegee",
	reports: "celebrate",
	catalog: "recycle",
	users: "akimbo",
	settings: "kneel",
};

interface GuideState {
	/** Zero aparece solo la primera vez que la persona abre cada módulo. */
	auto: boolean;
	seen: string[];
}

const storageKey = (userId: string) => `gd-zero:${userId}`;

/** Preferencia por persona, guardada en el dispositivo. Sin almacenamiento, Zero no aparece solo. */
export function readGuideState(userId: string): GuideState {
	try {
		const raw = localStorage.getItem(storageKey(userId));
		if (!raw) return { auto: true, seen: [] };
		const value = JSON.parse(raw) as Partial<GuideState>;
		return { auto: value.auto !== false, seen: Array.isArray(value.seen) ? value.seen : [] };
	} catch {
		return { auto: false, seen: [] };
	}
}

function write(userId: string, state: GuideState) {
	try {
		localStorage.setItem(storageKey(userId), JSON.stringify(state));
	} catch {
		// Navegación privada o almacenamiento lleno: la guía sigue disponible con su botón.
	}
}

export function markGuideSeen(userId: string, guide: GuideKey) {
	const state = readGuideState(userId);
	if (!state.seen.includes(guide)) write(userId, { ...state, seen: [...state.seen, guide] });
}

/** Al volver a activarlo, Zero explica otra vez cada módulo. */
export function setGuideAuto(userId: string, auto: boolean) {
	write(userId, auto ? { auto, seen: [] } : { ...readGuideState(userId), auto });
}

export function shouldAutoOpen(userId: string, guide: GuideKey): boolean {
	const state = readGuideState(userId);
	return state.auto && !state.seen.includes(guide);
}
