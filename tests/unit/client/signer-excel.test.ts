import JSZip from "jszip";
import { describe, expect, it } from "vite-plus/test";
import { readSignatureSheet } from "../../../src/client/routes/admin/signer-excel.ts";

const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const rels = (items: Record<string, string>) =>
	`<Relationships>${Object.entries(items)
		.map(([id, target]) => `<Relationship Id="${id}" Target="${target}"/>`)
		.join("")}</Relationships>`;
const PNG = new Uint8Array([137, 80, 78, 71]);
const JPG = new Uint8Array([255, 216, 255]);

/** Libro mínimo: Ana con la imagen dentro de la celda, Beto con una flotante y Carla sin firma. */
async function workbook(sheetName = "Firmas") {
	const zip = new JSZip();
	const files: Record<string, string | Uint8Array> = {
		"xl/workbook.xml": `<workbook ${R}><sheets><sheet name="Áreas" r:id="rId1"/><sheet name="${sheetName}" r:id="rId2"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": rels({
			rId1: "worksheets/sheet1.xml",
			rId2: "/xl/worksheets/sheet2.xml",
		}),
		"xl/sharedStrings.xml":
			"<sst><si><t>Nombre del responsable</t></si><si><r><t>Ana </t></r><r><t> Ejemplo</t></r></si><si><t>Carla Ejemplo</t></si></sst>",
		"xl/worksheets/sheet1.xml": "<worksheet><sheetData/></worksheet>",
		"xl/worksheets/sheet2.xml": `<worksheet><sheetData>
			<row r="1"><c r="A1" t="inlineStr"><is><t>Título</t></is></c></row>
			<row r="4"><c r="A4" t="s"><v>0</v></c><c r="B4" t="inlineStr"><is><t>Firma</t></is></c></row>
			<row r="5"><c r="A5" t="s"><v>1</v></c><c r="B5" t="e" vm="2"><v>#VALUE!</v></c></row>
			<row r="6"><c r="A6" t="inlineStr"><is><t>Beto Ejemplo</t></is></c></row>
			<row r="7"><c r="A7" t="s"><v>2</v></c></row>
			<row r="8"><c r="A8"/></row>
		</sheetData></worksheet>`,
		"xl/worksheets/_rels/sheet2.xml.rels": rels({ rId1: "../drawings/drawing1.xml" }),
		"xl/drawings/drawing1.xml": `<xdr:wsDr xmlns:xdr="x" xmlns:a="a" ${R}><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:row>5</xdr:row></xdr:from><xdr:pic><a:blip r:embed="rId1"/></xdr:pic></xdr:twoCellAnchor></xdr:wsDr>`,
		"xl/drawings/_rels/drawing1.xml.rels": rels({ rId1: "../media/image2.jpg" }),
		"xl/metadata.xml":
			'<metadata><futureMetadata name="XLRICHVALUE"><bk><extLst><ext><xlrd:rvb xmlns:xlrd="d" i="0"/></ext></extLst></bk><bk><extLst><ext><xlrd:rvb xmlns:xlrd="d" i="1"/></ext></extLst></bk></futureMetadata><valueMetadata><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></valueMetadata></metadata>',
		"xl/richData/rdrichvalue.xml":
			"<rvData><rv s='0'><v>1</v><v>5</v></rv><rv s='0'><v>0</v><v>5</v></rv></rvData>",
		"xl/richData/richValueRel.xml": `<richValueRels ${R}><rel r:id="rId1"/><rel r:id="rId2"/></richValueRels>`,
		"xl/richData/_rels/richValueRel.xml.rels": rels({
			rId1: "../media/image1.png",
			rId2: "../media/otra.png",
		}),
		"xl/media/image1.png": PNG,
		"xl/media/image2.jpg": JPG,
	};
	for (const [path, data] of Object.entries(files)) zip.file(path, data);
	return zip.generateAsync({ type: "arraybuffer" });
}

describe("firmas desde Excel", () => {
	it("une cada nombre con la imagen de su fila, dentro de la celda o flotante", async () => {
		const rows = await readSignatureSheet(await workbook());
		expect(rows.map((r) => [r.fullName, r.image?.type, r.image?.size])).toEqual([
			["Ana Ejemplo", "image/png", PNG.length],
			["Beto Ejemplo", "image/jpeg", JPG.length],
			["Carla Ejemplo", undefined, undefined],
		]);
	});

	it("sin hoja de firmas no trae nada", async () => {
		expect(await readSignatureSheet(await workbook("Otra"))).toEqual([]);
	});
});
