import {
	readingsStatus,
	type RoundContent,
	roundGaps,
	type RoundReadingsStatus,
	type SignatureRole,
} from "./schemas.ts";

/**
 * Informe del día (ADR 0031 y 0045): la habitación y sus equipos realizados el mismo día van en una
 * sola hoja del formato. Módulo puro: cada visita conserva su ronda.
 */

interface DailySignature {
	role: SignatureRole;
	fullName: string;
	jobTitle: string | null;
	signatureSvg: string;
}

export interface DailyVisit {
	order: {
		code: string;
		assetId: string;
		assetCode: string;
		/** Habitación donde está el equipo; sin ella, la hoja es la del propio activo. */
		roomId?: string | null;
	};
	/** Día en que se realizó (AAAA-MM-DD). */
	visitDate: string;
	/** `null` si la visita se marcó como realizada y aún no se registra. */
	round: (RoundContent & { signatures: readonly DailySignature[] }) | null;
}

export interface DailyReport<V extends DailyVisit> {
	key: string;
	date: string;
	/** La habitación de la hoja, o el equipo que no está en ninguna. */
	placeId: string;
	visits: V[];
}

/** Una hoja por habitación y día, en el orden en que llegan los días; dentro, por código. */
export function dailyReports<V extends DailyVisit>(visits: readonly V[]): DailyReport<V>[] {
	const map = new Map<string, DailyReport<V>>();
	for (const v of visits) {
		const placeId = v.order.roomId ?? v.order.assetId;
		const key = `${v.visitDate}|${placeId}`;
		const report = map.get(key);
		if (report) report.visits.push(v);
		else map.set(key, { key, date: v.visitDate, placeId, visits: [v] });
	}
	for (const r of map.values())
		r.visits.sort((a, b) =>
			a.order.assetCode.localeCompare(b.order.assetCode, "es", { numeric: true }),
		);
	return [...map.values()];
}

export interface DailySummary {
	/** La primera hora de inicio y la última hora final entre las visitas. */
	startTime: string | null;
	endTime: string | null;
	/** Las ubicaciones escritas en las rondas, sin repetir; vacío si nadie escribió ninguna. */
	locations: string[];
	otherNotes: string | null;
	/** Sí solo si todas respondieron que sí; No si alguna respondió que no. */
	batteryConnected: boolean | null;
	batteryReason: string | null;
	readings: RoundReadingsStatus;
}

/** Los campos únicos de la hoja, a partir de las rondas de cada visita. */
export function dailySummary(visits: readonly DailyVisit[]): DailySummary {
	const rounds = visits.flatMap((v) =>
		v.round ? [{ ...v.round, assetCode: v.order.assetCode }] : [],
	);
	/** Con varias visitas, cada texto dice de cuál es. */
	const texts = (pick: (r: (typeof rounds)[number]) => string | null) => {
		const found = rounds.flatMap((r) => {
			const text = pick(r);
			return text ? [visits.length > 1 ? `${r.assetCode}: ${text}` : text] : [];
		});
		return found.length > 0 ? found.join("\n") : null;
	};
	const starts = rounds.flatMap((r) => r.startTime ?? []).sort();
	const ends = rounds.flatMap((r) => r.endTime ?? []).sort();
	const answers = visits.map((v) => v.round?.batteryConnected ?? null);
	return {
		startTime: starts[0] ?? null,
		endTime: ends.at(-1) ?? null,
		locations: [...new Set(rounds.flatMap((r) => r.specificLocation || []))],
		otherNotes: texts((r) => r.otherNotes),
		batteryConnected: answers.includes(false) ? false : answers.includes(null) ? null : true,
		batteryReason: texts((r) => r.batteryReason),
		readings: readingsStatus(rounds.flatMap((r) => r.readings)),
	};
}

export interface DailyRole<V extends DailyVisit> {
	/** Firmas distintas de este papel; casi siempre una sola para toda la hoja. */
	signatures: DailySignature[];
	/** Visitas que aún no tienen esta firma. */
	unsigned: V[];
}

/** Estado de una firma en la hoja del día. */
export function dailyRole<V extends DailyVisit>(
	visits: readonly V[],
	role: SignatureRole,
): DailyRole<V> {
	const signatures = new Map<string, DailySignature>();
	const unsigned: V[] = [];
	for (const v of visits) {
		const s = v.round?.signatures.find((x) => x.role === role);
		if (s) signatures.set(`${s.fullName}|${s.signatureSvg}`, s);
		else unsigned.push(v);
	}
	return { signatures: [...signatures.values()], unsigned };
}

/** Visitas a las que les falta algo para que la hoja se pueda firmar. */
export const dailyIncomplete = <V extends DailyVisit>(visits: readonly V[]): V[] =>
	visits.filter((v) => v.round === null || roundGaps(v.round).length > 0);

/** ¿Ya firmaron en todas las visitas quien entrega y quien recibe? Solo entonces se revisa. */
export const readyForReview = (visits: readonly DailyVisit[]): boolean =>
	(["delivered", "received"] as const).every(
		(role) => dailyRole(visits, role).unsigned.length === 0,
	);

/** Qué le falta a la hoja: firmarla, revisarla o nada. */
export const dailyPending = (visits: readonly DailyVisit[]): "sign" | "review" | null =>
	!readyForReview(visits)
		? "sign"
		: dailyRole(visits, "reviewed").unsigned.length > 0
			? "review"
			: null;
