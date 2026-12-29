import fontkit from "@pdf-lib/fontkit";
import {
	LineCapStyle,
	PDFDocument,
	type PDFFont,
	type PDFImage,
	type PDFPage,
	rgb,
	type RGB,
} from "pdf-lib";
import mono400 from "../../assets/pdf/mono-400.ttf?url";
import sans400 from "../../assets/pdf/sans-400.ttf?url";
import sans600 from "../../assets/pdf/sans-600.ttf?url";
import sans700 from "../../assets/pdf/sans-700.ttf?url";

/**
 * Pasa las hojas del informe a un PDF, en el navegador (ADR 0051). Copia lo que ya está en pantalla,
 * línea por línea: texto seleccionable, bordes y firmas en el mismo lugar que en `RoundSheet`.
 */

/** Carta, en puntos, con márgenes de 10 mm arriba y abajo y 13 mm a los lados. */
const PAGE = { width: 612, height: 792 };
const MARGIN = { x: 36.8, y: 28.3 };
/** Una hoja apenas más alta que la página se reduce hasta aquí antes de pasar a otra. */
const MIN_SHRINK = 0.8;
const GAP = 8;

interface Fonts {
	sans: Record<400 | 600 | 700, PDFFont>;
	mono: PDFFont;
	/** Caracteres que trae la fuente; los demás se dibujan o se omiten. */
	known: Set<number>;
}

/** Convierte puntos de la pantalla en puntos del PDF para una página. */
interface Place {
	page: PDFPage;
	x: (px: number) => number;
	y: (px: number) => number;
	scale: number;
}
/** Un trazo de la hoja, con su altura en pantalla para saber en qué página va. */
interface Mark {
	top: number;
	draw: (place: Place) => void;
}

function color(css: string): { color: RGB; opacity: number } | null {
	const [r, g, b, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
	if (r === undefined || g === undefined || b === undefined || a === 0) return null;
	return { color: rgb(r / 255, g / 255, b / 255), opacity: a };
}

const line = (
	{ page, x, y, scale }: Place,
	[x1, y1, x2, y2]: readonly [number, number, number, number],
	width: number,
	ink: RGB,
	lineCap = LineCapStyle.Butt,
) =>
	page.drawLine({
		start: { x: x(x1), y: y(y1) },
		end: { x: x(x2), y: y(y2) },
		thickness: width * scale,
		color: ink,
		lineCap,
	});

/** Los signos que la fuente no trae, en trazos sobre un cuadro de 1 × 1. */
const DRAWN: Record<string, readonly (readonly [number, number, number, number])[]> = {
	"✓": [
		[0.12, 0.55, 0.38, 0.8],
		[0.38, 0.8, 0.85, 0.22],
	],
	"✕": [
		[0.18, 0.25, 0.8, 0.8],
		[0.8, 0.25, 0.18, 0.8],
	],
	"→": [
		[0.08, 0.55, 0.9, 0.55],
		[0.62, 0.32, 0.9, 0.55],
		[0.62, 0.78, 0.9, 0.55],
	],
};

interface Piece {
	text: string;
	rect: DOMRect;
}

/** Separa un texto en los tramos que quedaron en cada renglón, con su lugar en pantalla. */
function pieces(node: Text): Piece[] {
	const out: Piece[] = [];
	const range = document.createRange();
	const add = (text: string, start: number, end: number, joined: boolean) => {
		range.setStart(node, start);
		range.setEnd(node, end);
		const rects = [...range.getClientRects()].filter((r) => r.width > 0);
		const [rect] = rects;
		if (!rect) return;
		// Una palabra partida en dos renglones se separa letra por letra.
		if (rects.length > 1 && text.length > 1) {
			for (let i = start; i < end; i++) add(node.data.slice(i, i + 1), i, i + 1, i > start);
			return;
		}
		const last = out.at(-1);
		if (last && Math.abs(last.rect.top - rect.top) < 1 && rect.left >= last.rect.left) {
			last.text += (joined ? "" : " ") + text;
			last.rect = new DOMRect(
				last.rect.left,
				last.rect.top,
				rect.right - last.rect.left,
				last.rect.height,
			);
		} else out.push({ text, rect });
	};
	// Los signos dibujados van solos: su ancho no es el de la fuente.
	for (const m of node.data.matchAll(/[✓✕→]|[^\s✓✕→]+/g)) {
		if (DRAWN[m[0]]) {
			range.setStart(node, m.index);
			range.setEnd(node, m.index + 1);
			const rect = range.getBoundingClientRect();
			if (rect.width > 0) out.push({ text: m[0], rect }, { text: "", rect: new DOMRect() });
		} else add(m[0], m.index, m.index + m[0].length, false);
	}
	return out.filter((p) => p.text);
}

function textMarks(node: Text, fonts: Fonts): Mark[] {
	const parent = node.parentElement;
	if (!parent || !node.data.trim()) return [];
	const style = getComputedStyle(parent);
	const ink = color(style.color)?.color ?? rgb(0, 0, 0);
	const size = Number.parseFloat(style.fontSize);
	const weight = Number(style.fontWeight);
	const font = style.fontFamily.includes("Mono")
		? fonts.mono
		: fonts.sans[weight >= 700 ? 700 : weight >= 600 ? 600 : 400];
	return pieces(node).map(({ text, rect }) => {
		const strokes = DRAWN[text];
		if (strokes)
			return {
				top: rect.top,
				draw: (place) => {
					const top = rect.top + (rect.height - size) / 2;
					for (const [x1, y1, x2, y2] of strokes)
						line(
							place,
							[
								rect.left + x1 * rect.width,
								top + y1 * size,
								rect.left + x2 * rect.width,
								top + y2 * size,
							],
							size * 0.09,
							ink,
							LineCapStyle.Round,
						);
				},
			};
		const shown = Array.from(style.textTransform === "uppercase" ? text.toUpperCase() : text)
			.map((ch) => (fonts.known.has(ch.codePointAt(0) ?? 0) ? ch : "?"))
			.join("");
		return {
			top: rect.top,
			draw: ({ page, x, y, scale }) => {
				const width = font.widthOfTextAtSize(shown, size);
				// La fuente del navegador es variable: se ajusta si quedara más ancha que su lugar.
				const fit = Math.min(1, rect.width / width);
				// Línea base: la fuente sube 984 y baja 316 de cada 1.000.
				const baseline = rect.top + rect.height * (984 / 1300);
				page.drawText(shown, {
					x: x(rect.left),
					y: y(baseline),
					size: size * scale * fit,
					font,
					color: ink,
				});
			},
		};
	});
}

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;

function boxMarks(el: Element): Mark[] {
	const style = getComputedStyle(el);
	const r = el.getBoundingClientRect();
	if (r.width === 0 || r.height === 0) return [];
	const marks: Mark[] = [];
	const fill = color(style.backgroundColor);
	if (fill)
		marks.push({
			top: r.top,
			draw: ({ page, x, y, scale }) =>
				page.drawRectangle({
					x: x(r.left),
					y: y(r.bottom),
					width: r.width * scale,
					height: r.height * scale,
					color: fill.color,
					opacity: fill.opacity,
				}),
		});
	for (const side of SIDES) {
		const width = Number.parseFloat(style[`border${side}Width`]);
		const ink = color(style[`border${side}Color`]);
		if (!width || !ink || style[`border${side}Style`] === "none") continue;
		const edge = {
			Top: [r.left, r.top, r.right, r.top],
			Right: [r.right, r.top, r.right, r.bottom],
			Bottom: [r.left, r.bottom, r.right, r.bottom],
			Left: [r.left, r.top, r.left, r.bottom],
		} as const;
		marks.push({ top: r.top, draw: (place) => line(place, edge[side], 1, ink.color) });
	}
	return marks;
}

/** Una imagen de la hoja (logo o firma) como PNG, a buena resolución para imprimir. */
async function imageMark(
	doc: PDFDocument,
	img: HTMLImageElement,
	cache: Map<string, PDFImage>,
): Promise<Mark[]> {
	await img.decode().catch(() => undefined);
	const box = img.getBoundingClientRect();
	const ratio = img.naturalWidth / img.naturalHeight || box.width / box.height;
	if (!box.width || !box.height || !ratio) return [];
	// Igual que `object-fit: contain`.
	const width = Math.min(box.width, box.height * ratio);
	const height = width / ratio;
	const left = box.left + (box.width - width) / 2;
	const top = box.top + (box.height - height) / 2;
	const key = `${img.src}|${Math.round(width)}`;
	let image = cache.get(key);
	if (!image) {
		const canvas = document.createElement("canvas");
		canvas.width = Math.ceil(width * 4);
		canvas.height = Math.ceil(height * 4);
		canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
		image = await doc.embedPng(canvas.toDataURL("image/png"));
		cache.set(key, image);
	}
	const embedded = image;
	return [
		{
			top: box.top,
			draw: ({ page, x, y, scale }) =>
				page.drawImage(embedded, {
					x: x(left),
					y: y(top + height),
					width: width * scale,
					height: height * scale,
				}),
		},
	];
}

/** Todo lo que se ve dentro de un elemento, en el orden en que se pinta. */
async function marksOf(
	doc: PDFDocument,
	root: Element,
	fonts: Fonts,
	cache: Map<string, PDFImage>,
	skip?: Element | null,
): Promise<Mark[]> {
	const marks: Mark[] = [];
	const visit = async (node: Node): Promise<void> => {
		if (node instanceof Text) {
			marks.push(...textMarks(node, fonts));
			return;
		}
		if (!(node instanceof Element) || node === skip) return;
		if (node instanceof HTMLImageElement) {
			marks.push(...(await imageMark(doc, node, cache)));
			return;
		}
		if (node instanceof SVGSVGElement) {
			// La diagonal que anula las filas vacías.
			const r = node.getBoundingClientRect();
			const ink = color(getComputedStyle(node.querySelector("line") ?? node).stroke);
			if (ink)
				marks.push({
					top: r.top,
					draw: (place) => line(place, [r.left, r.top, r.right, r.bottom], 1, ink.color),
				});
			return;
		}
		marks.push(...boxMarks(node));
		for (const child of node.childNodes) await visit(child);
	};
	await visit(root);
	return marks;
}

/** Dónde se puede cortar la hoja: antes de una fila o de un bloque que no se parte. */
function pageCuts(sheet: Element, top: number, bottom: number, room: number): number[] {
	const blocks = [
		...sheet.querySelectorAll(
			".sheet-format, .sheet-battery, .sheet-head, .sheet-signatures, tr:not(.sheet-format tr, .sheet-battery tr)",
		),
	].map((el) => el.getBoundingClientRect());
	const cuts = [top];
	let start = top;
	while (bottom - start > room) {
		const next = blocks.find((b) => b.top > start + 1 && b.bottom > start + room);
		if (!next) break;
		start = next.top;
		cuts.push(start);
	}
	return cuts;
}

async function addSheet(
	doc: PDFDocument,
	sheet: Element,
	fonts: Fonts,
	cache: Map<string, PDFImage>,
) {
	const footer = sheet.querySelector("footer");
	const body = await marksOf(doc, sheet, fonts, cache, footer);
	const foot = footer ? await marksOf(doc, footer, fonts, cache) : [];
	const area = [...sheet.children]
		.filter((el) => el !== footer)
		.map((el) => el.getBoundingClientRect());
	const footArea = footer?.getBoundingClientRect();
	const left = Math.min(...area.map((r) => r.left));
	const right = Math.max(...area.map((r) => r.right));
	const top = Math.min(...area.map((r) => r.top));
	const bottom = Math.max(...area.map((r) => r.bottom));

	const full = (PAGE.width - 2 * MARGIN.x) / (right - left);
	const usable = PAGE.height - 2 * MARGIN.y;
	const footHeight = footArea ? footArea.height + GAP : 0;
	const shrink = Math.min(1, usable / full / (bottom - top + footHeight));
	const scale = full * (shrink >= MIN_SHRINK ? shrink : 1);
	const cuts = pageCuts(sheet, top, bottom, usable / scale - footHeight);
	const x0 = (PAGE.width - (right - left) * scale) / 2;
	const x = (px: number) => x0 + (px - left) * scale;
	cuts.forEach((start, i) => {
		const end = cuts[i + 1] ?? Number.POSITIVE_INFINITY;
		const page = doc.addPage([PAGE.width, PAGE.height]);
		const y = (px: number) => PAGE.height - MARGIN.y - (px - start) * scale;
		for (const m of body)
			if (m.top >= start - 0.5 && m.top < end - 0.5) m.draw({ page, x, y, scale });
		// El pie va abajo en cada página.
		if (footArea)
			for (const m of foot)
				m.draw({ page, x, y: (px) => MARGIN.y + (footArea.bottom - px) * scale, scale });
	});
}

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
	doc.registerFontkit(fontkit);
	const [a, b, c, d] = await Promise.all(
		[sans400, sans600, sans700, mono400].map(async (url) => {
			const res = await fetch(url);
			if (!res.ok) throw new Error(`No se pudo cargar la fuente: ${res.status}`);
			return doc.embedFont(await res.arrayBuffer(), { subset: true });
		}),
	);
	if (!a || !b || !c || !d) throw new Error("Faltan fuentes");
	return { sans: { 400: a, 600: b, 700: c }, mono: d, known: new Set(a.getCharacterSet()) };
}

/** Arma el PDF con una hoja tras otra. `onProgress` recibe cuántas van listas. */
export async function sheetsPdf(
	sheets: readonly Element[],
	title: string,
	onProgress?: (done: number) => void,
): Promise<Blob> {
	await document.fonts.ready;
	const doc = await PDFDocument.create();
	doc.setTitle(title);
	doc.setLanguage("es-CO");
	doc.setCreator("Gestión de Desincrustación");
	const fonts = await loadFonts(doc);
	const cache = new Map<string, PDFImage>();
	for (const [i, sheet] of sheets.entries()) {
		await addSheet(doc, sheet, fonts, cache);
		onProgress?.(i + 1);
		// Un respiro para que la pantalla no se congele con muchas hojas.
		await new Promise((resolve) => setTimeout(resolve));
	}
	return new Blob([(await doc.save()) as BlobPart], { type: "application/pdf" });
}
