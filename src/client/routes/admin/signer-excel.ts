import type JSZip from "jszip";
import { normalizeText } from "../../../shared/catalog-import.ts";

/**
 * Lee la hoja «Firmas» de un Excel: un nombre por fila con la imagen de su firma. ExcelJS no conoce
 * las imágenes puestas dentro de la celda (Excel 365), así que se leen las partes del archivo.
 * También sirven las imágenes flotantes, por la fila en la que empiezan.
 */
export interface SheetSignature {
	fullName: string;
	image: Blob | null;
}

const MIME: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	bmp: "image/bmp",
};

const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS("*", name)];
const textOf = (node: Element) =>
	all(node, "t")
		.map((t) => t.textContent ?? "")
		.join("");
const relId = (node: Element) =>
	[...node.attributes].find((a) => /(^|:)(id|embed)$/.test(a.name) && a.name.includes(":"))?.value;

/** «../media/image1.png» visto desde «xl/richData/x.xml» es «xl/media/image1.png». */
function resolve(from: string, target: string) {
	if (target.startsWith("/")) return target.slice(1);
	const parts = from.split("/").slice(0, -1);
	for (const step of target.split("/")) {
		if (step === "..") parts.pop();
		else if (step !== ".") parts.push(step);
	}
	return parts.join("/");
}

function reader(zip: JSZip) {
	const xml = async (path: string) => {
		const text = await zip.file(path)?.async("string");
		return text ? new DOMParser().parseFromString(text, "application/xml") : null;
	};
	const rels = async (path: string) => {
		const at = path.lastIndexOf("/") + 1;
		const doc = await xml(`${path.slice(0, at)}_rels/${path.slice(at)}.rels`);
		return new Map(
			(doc ? all(doc, "Relationship") : []).map((r) => [
				r.getAttribute("Id") ?? "",
				resolve(path, r.getAttribute("Target") ?? ""),
			]),
		);
	};
	return { xml, rels };
}

/** Imagen de cada celda que lleva una adentro: `vm` de la celda → ruta en el archivo. */
async function cellImages({ xml, rels }: ReturnType<typeof reader>) {
	const richPath = "xl/richData/richValueRel.xml";
	const [metadata, values, relations, targets] = await Promise.all([
		xml("xl/metadata.xml"),
		xml("xl/richData/rdrichvalue.xml"),
		xml(richPath),
		rels(richPath),
	]);
	const found = new Map<string, string>();
	if (!metadata || !values || !relations) return found;
	const rich = all(metadata, "futureMetadata").find(
		(f) => f.getAttribute("name") === "XLRICHVALUE",
	);
	const future = rich ? all(rich, "bk") : [];
	const rows = all(values, "rv");
	const paths = all(relations, "rel").map((r) => targets.get(relId(r) ?? ""));
	const cells = all(metadata, "valueMetadata").flatMap((v) => all(v, "bk"));
	cells.forEach((bk, i) => {
		const v = Number(all(bk, "rc")[0]?.getAttribute("v"));
		const block = future[v];
		const row = rows[Number((block ? all(block, "rvb") : [])[0]?.getAttribute("i"))];
		const path = paths[Number((row ? all(row, "v") : [])[0]?.textContent)];
		if (path) found.set(String(i + 1), path);
	});
	return found;
}

/** Imágenes flotantes de la hoja: número de fila → ruta en el archivo. */
async function floatingImages({ xml, rels }: ReturnType<typeof reader>, sheetPath: string) {
	const found = new Map<number, string>();
	for (const path of (await rels(sheetPath)).values()) {
		if (!path.includes("/drawings/drawing")) continue;
		const [doc, targets] = await Promise.all([xml(path), rels(path)]);
		for (const anchor of doc ? [...all(doc, "twoCellAnchor"), ...all(doc, "oneCellAnchor")] : []) {
			const [from] = all(anchor, "from");
			const [row] = from ? all(from, "row") : [];
			const [blip] = all(anchor, "blip");
			const image = blip && targets.get(relId(blip) ?? "");
			if (row && image) found.set(Number(row.textContent) + 1, image);
		}
	}
	return found;
}

export async function readSignatureSheet(data: ArrayBuffer): Promise<SheetSignature[]> {
	const { default: Zip } = await import("jszip");
	const zip = await Zip.loadAsync(data);
	const parts = reader(zip);
	const [workbook, sheets, strings] = await Promise.all([
		parts.xml("xl/workbook.xml"),
		parts.rels("xl/workbook.xml"),
		parts.xml("xl/sharedStrings.xml"),
	]);
	const entry = (workbook ? all(workbook, "sheet") : []).find((s) =>
		normalizeText(s.getAttribute("name") ?? "").startsWith("firma"),
	);
	const sheetPath = entry && sheets.get(relId(entry) ?? "");
	const sheet = sheetPath ? await parts.xml(sheetPath) : null;
	if (!sheetPath || !sheet) return [];
	const shared = strings ? all(strings, "si").map(textOf) : [];
	const [inCell, floating] = await Promise.all([
		cellImages(parts),
		floatingImages(parts, sheetPath),
	]);
	const cellText = (cell: Element) =>
		(cell.getAttribute("t") === "s"
			? (shared[Number(all(cell, "v")[0]?.textContent)] ?? "")
			: textOf(cell)
		)
			.replace(/\s+/g, " ")
			.trim();
	const column = (cell: Element) => (cell.getAttribute("r") ?? "").replace(/\d+/g, "");

	let nameColumn: string | null = null;
	const out: SheetSignature[] = [];
	for (const row of all(sheet, "row")) {
		const cells = all(row, "c");
		if (nameColumn === null) {
			const header = cells.find((c) => normalizeText(cellText(c)).startsWith("nombre"));
			if (header) nameColumn = column(header);
			continue;
		}
		const nameCell = cells.find((c) => column(c) === nameColumn);
		const fullName = nameCell ? cellText(nameCell) : "";
		if (!fullName) continue;
		const path =
			cells.map((c) => inCell.get(c.getAttribute("vm") ?? "")).find(Boolean) ??
			floating.get(Number(row.getAttribute("r")));
		const type = MIME[path?.split(".").at(-1)?.toLowerCase() ?? ""];
		const bytes = path && type ? await zip.file(path)?.async("arraybuffer") : undefined;
		out.push({ fullName, image: bytes && type ? new Blob([bytes], { type }) : null });
	}
	return out;
}
