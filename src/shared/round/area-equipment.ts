import { normalizeText } from "../catalog-import.ts";

/**
 * Equipos asociados a cada área (ADR 0048). Un grupo («UCI», «Carro de paro») dice qué equipos se
 * revisan y se miden; cada área del catálogo apunta a su grupo. Módulo puro.
 */

export interface EquipmentGroupInput {
	name: string;
	equipment: string[];
}

const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** «EQUIPO DE RAYOS X» pasa a «Equipo de rayos X»; las siglas cortas («ECG») se quedan. */
const quiet = (text: string) =>
	text.length > 4 && text === text.toUpperCase()
		? capital(text.toLowerCase().replace(/\bx\b/g, "X"))
		: capital(text);

/**
 * Lee la hoja «Áreas» del Excel: el área en la primera columna y un equipo por fila en la segunda.
 * El área se escribe una vez (celda combinada) y vale para las filas que siguen. A la derecha puede
 * haber más pares de columnas sin encabezado, con otra área al lado (TAC 1 y TAC 2).
 */
export function parseEquipmentSheet(rows: readonly (readonly string[])[]): EquipmentGroupInput[] {
	const header = rows.findIndex(
		(r) =>
			r.some((c) => /^areas?$/.test(normalizeText(c))) &&
			r.some((c) => normalizeText(c).startsWith("equipo")),
	);
	const titles = (rows[header] ?? []).map(normalizeText);
	const areaColumn = header < 0 ? 0 : titles.findIndex((t) => /^areas?$/.test(t));
	const equipmentColumn = header < 0 ? 1 : titles.findIndex((t) => t.startsWith("equipo"));
	const groups = new Map<string, EquipmentGroupInput>();
	const pairs: [number, number][] = [[areaColumn, equipmentColumn]];
	const width = Math.max(0, ...rows.map((r) => r.length));
	if (equipmentColumn === areaColumn + 1)
		for (let i = equipmentColumn + 1; i + 1 < width && !titles[i] && !titles[i + 1]; i += 2)
			pairs.push([i, i + 1]);
	const current: (EquipmentGroupInput | undefined)[] = [];
	for (const row of rows.slice(header + 1))
		for (const [i, [areaAt, equipmentAt]] of pairs.entries()) {
			const area = clean(row[areaAt] ?? "");
			const equipment = quiet(clean(row[equipmentAt] ?? ""));
			if (area) {
				const key = normalizeText(area);
				const group = groups.get(key) ?? { name: area, equipment: [] };
				groups.set(key, group);
				current[i] = group;
			}
			const group = current[i];
			if (!equipment || !group) continue;
			const known = group.equipment.some((e) => normalizeText(e) === normalizeText(equipment));
			if (!known) group.equipment.push(equipment);
		}
	return [...groups.values()].filter((g) => g.equipment.length > 0);
}

/** Palabras que no distinguen un área de otra. «Sala» solo cuenta si no hay nada más. */
const FILLER = new Set(["de", "del", "la", "el", "los", "las", "para", "y"]);

/** Palabras de un nombre, sin tildes ni plural: «Cuartos de equipos» y «Cuarto de Equipos» coinciden. */
const words = (text: string) =>
	normalizeText(text)
		.split(/[^a-z0-9]+/)
		.filter((w) => w && !FILLER.has(w))
		.map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

export interface MatchableArea {
	name: string;
	typeName: string;
	unitName: string;
	class: "room" | "equipment";
}

/**
 * Grupo que corresponde a un área por su nombre; si el nombre no dice nada, por su tipo y, en los
 * espacios, por su servicio («Habitación 314» de Hospitalización). Gana el grupo con más palabras en
 * común y, si empatan, el que aparece primero en el nombre: «Carro de paro UCI» es un carro de paro.
 * Devuelve `null` cuando nada coincide: esa área la asigna una persona.
 */
export function groupMatcher<G extends { name: string }>(
	groups: readonly G[],
): (area: MatchableArea) => G | null {
	// «Equipos de pasillo/ Cuartos de equipos» son dos nombres del mismo grupo.
	const options = groups.flatMap((group) =>
		group.name.split("/").flatMap((part) => {
			const all = words(part);
			const specific = all.filter((w) => w !== "sala");
			const tokens = specific.length > 0 ? specific : all;
			return tokens.length > 0 ? [{ group, tokens }] : [];
		}),
	);
	const best = (text: string, context = "") => {
		const own = words(text);
		const around = new Set([...own, ...words(context)]);
		let found: { group: G; size: number; at: number } | null = null;
		for (const { group, tokens } of options) {
			const at = own.findIndex((w) => tokens.includes(w));
			if (at < 0 || !tokens.every((t) => around.has(t))) continue;
			const size = tokens.length;
			if (!found || size > found.size || (size === found.size && at < found.at))
				found = { group, size, at };
		}
		return found?.group ?? null;
	};
	return (area) =>
		best(area.name, area.unitName) ??
		best(area.typeName) ??
		(area.class === "room" ? best(area.unitName) : null);
}

/** El grupo que se llama igual que el área: «TAC 1» para el área TAC 1, sin mirar tildes ni plurales. */
export function sameNameGroup<G extends { name: string }>(
	groups: readonly G[],
): (areaName: string) => G | null {
	const key = (text: string) => words(text).join(" ");
	const byName = new Map(groups.map((g) => [key(g.name), g]));
	return (areaName) => byName.get(key(areaName)) ?? null;
}

/** «Bomba de infusión 2» es otra unidad de «Bomba de infusión»; `null` si no es de la lista del área. */
export function areaEquipmentOf(name: string, list: readonly string[]): string | null {
	return list.find((e) => e === name) ?? list.find((e) => e === name.replace(/ \d+$/, "")) ?? null;
}

/** Nombre de una unidad más del mismo equipo: el siguiente número libre. */
export function nextUnitName(base: string, present: readonly string[]): string {
	const numbers = present.flatMap((name) => {
		if (name === base) return [1];
		const tail = name.startsWith(`${base} `) ? name.slice(base.length + 1) : "";
		return /^\d+$/.test(tail) ? [Number(tail)] : [];
	});
	return numbers.length === 0 ? base : `${base} ${Math.max(...numbers) + 1}`;
}

/**
 * Con qué empieza la ronda de un área: lo que el catálogo ubica en ella y los equipos de su grupo.
 * Cada equipo es una superficie por medir; las demás superficies van después.
 */
export function areaSuggestions(
	own: readonly { name: string; serial: string | null }[],
	group: readonly string[],
	surfaces: readonly string[],
): { equipment: { name: string; serial: string | null }[]; surfaces: string[] } {
	if (group.length === 0) return { equipment: [...own], surfaces: [...surfaces] };
	const located = new Set(own.map((e) => normalizeText(e.name)));
	const equipment = [
		...own,
		...group
			.filter((name) => !located.has(normalizeText(name)))
			.map((name) => ({ name, serial: null })),
	];
	return { equipment, surfaces: [...new Set([...equipment.map((e) => e.name), ...surfaces])] };
}
