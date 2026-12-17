/**
 * Configuración de la entrega (ADR 0023). Valores por defecto de ejemplo,
 * configurables y versionados en `settings`.
 */
export const HANDOVER_SETTING_KEYS = {
	rejectionCountsAsRework: "handover.rejection_counts_as_rework",
	geolocation: "handover.geolocation",
	pinMaxFailures: "handover.pin_max_failures",
	pinLockoutMinutes: "handover.pin_lockout_minutes",
} as const;

export interface HandoverSettings {
	rejectionCountsAsRework: boolean;
	geolocation: boolean;
	pinMaxFailures: number;
	pinLockoutMinutes: number;
}

export const HANDOVER_DEFAULTS: HandoverSettings = {
	rejectionCountsAsRework: false,
	geolocation: false,
	pinMaxFailures: 5,
	pinLockoutMinutes: 15,
};

export function readHandoverSettings(
	rows: ReadonlyArray<{ key: string; valueJson: string; version: number }>,
): HandoverSettings {
	const latest = new Map<string, { version: number; value: unknown }>();
	for (const row of rows) {
		const current = latest.get(row.key);
		if (current && current.version >= row.version) continue;
		let value: unknown;
		try {
			value = (JSON.parse(row.valueJson) as { value?: unknown }).value;
		} catch {
			value = undefined;
		}
		latest.set(row.key, { version: row.version, value });
	}
	const K = HANDOVER_SETTING_KEYS;
	const D = HANDOVER_DEFAULTS;
	const bool = (key: string, fallback: boolean) => {
		const v = latest.get(key)?.value;
		return typeof v === "boolean" ? v : fallback;
	};
	const positive = (key: string, fallback: number) => {
		const v = latest.get(key)?.value;
		return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : fallback;
	};
	return {
		rejectionCountsAsRework: bool(K.rejectionCountsAsRework, D.rejectionCountsAsRework),
		geolocation: bool(K.geolocation, D.geolocation),
		pinMaxFailures: positive(K.pinMaxFailures, D.pinMaxFailures),
		pinLockoutMinutes: positive(K.pinLockoutMinutes, D.pinLockoutMinutes),
	};
}

/** ¿El PIN sigue bloqueado? */
export function pinLocked(lockedUntil: string | null, now: Date): boolean {
	return lockedUntil !== null && new Date(lockedUntil).getTime() > now.getTime();
}

/** Estado del PIN tras un intento fallido: se bloquea al llegar al máximo. */
export function afterPinFailure(
	failures: number,
	settings: Pick<HandoverSettings, "pinMaxFailures" | "pinLockoutMinutes">,
	now: Date,
): { failures: number; lockedUntil: string | null } {
	const next = failures + 1;
	if (next < settings.pinMaxFailures) return { failures: next, lockedUntil: null };
	return {
		failures: 0,
		lockedUntil: new Date(now.getTime() + settings.pinLockoutMinutes * 60_000).toISOString(),
	};
}
