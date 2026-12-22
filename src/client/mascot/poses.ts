import thumbsBody from "./assets/thumbs.webp";
import thumbsParts from "./assets/thumbs-partes.webp";
import mopBody from "./assets/mop.webp";
import mopParts from "./assets/mop-partes.webp";
import sprayBody from "./assets/spray.webp";
import sprayParts from "./assets/spray-partes.webp";
import recycleBody from "./assets/recycle.webp";
import recycleParts from "./assets/recycle-partes.webp";
import kneelBody from "./assets/kneel.webp";
import kneelParts from "./assets/kneel-partes.webp";
import squeegeeBody from "./assets/squeegee.webp";
import squeegeeParts from "./assets/squeegee-partes.webp";
import crossedBody from "./assets/crossed.webp";
import crossedParts from "./assets/crossed-partes.webp";
import clipboardBody from "./assets/clipboard.webp";
import clipboardParts from "./assets/clipboard-partes.webp";
import celebrateBody from "./assets/celebrate.webp";
import celebrateParts from "./assets/celebrate-partes.webp";

/**
 * Zero, la mascota institucional (ADR 0040). Cada pose son dos imágenes del mismo tamaño: el
 * cuerpo y sus partes móviles (orejas y párpados). `clip` recorta cada parte (arriba, derecha,
 * abajo, izquierda) y `pivot` es el punto donde se une la oreja; todo en proporción de la imagen.
 */
type Clip = readonly [number, number, number, number];
interface PoseData {
	body: string;
	parts: string;
	width: number;
	height: number;
	ears: readonly { clip: Clip; pivot: readonly [number, number] }[];
	eyes: Clip | null;
}

export const POSES = {
	thumbs: {
		body: thumbsBody,
		parts: thumbsParts,
		width: 547,
		height: 760,
		ears: [
			{ clip: [0.0484, 0.5975, 0.6285, 0.0227], pivot: [0.355, 0.137] },
			{ clip: [0.0593, 0.0199, 0.638, 0.7074], pivot: [0.766, 0.152] },
		],
		eyes: [0.1275, 0.2472, 0.7601, 0.4091],
	},
	mop: {
		body: mopBody,
		parts: mopParts,
		width: 572,
		height: 760,
		ears: [
			{ clip: [0.0343, 0.6289, 0.6706, 0.0211], pivot: [0.314, 0.143] },
			{ clip: [0.0515, 0.1509, 0.6587, 0.6281], pivot: [0.691, 0.141] },
		],
		eyes: [0.1208, 0.3211, 0.7696, 0.3772],
	},
	spray: {
		body: sprayBody,
		parts: sprayParts,
		width: 553,
		height: 760,
		ears: [
			{ clip: [0.0731, 0.5962, 0.5984, 0.0244], pivot: [0.349, 0.157] },
			{ clip: [0.0376, 0.0535, 0.6489, 0.6742], pivot: [0.757, 0.153] },
		],
		eyes: [0.1175, 0.2573, 0.7582, 0.416],
	},
	recycle: {
		body: recycleBody,
		parts: recycleParts,
		width: 591,
		height: 760,
		ears: [
			{ clip: [0.0734, 0.642, 0.6077, 0.0212], pivot: [0.32, 0.141] },
			{ clip: [0.0364, 0.1173, 0.6481, 0.6243], pivot: [0.7, 0.16] },
		],
		eyes: [0.1193, 0.3148, 0.7538, 0.3783],
	},
	kneel: {
		body: kneelBody,
		parts: kneelParts,
		width: 652,
		height: 760,
		ears: [
			{ clip: [0.0345, 0.5075, 0.6114, 0.1223], pivot: [0.428, 0.155] },
			{ clip: [0.0575, 0.0176, 0.6085, 0.7546], pivot: [0.803, 0.14] },
		],
		eyes: [0.1415, 0.1951, 0.7299, 0.4899],
	},
	squeegee: {
		body: squeegeeBody,
		parts: squeegeeParts,
		width: 605,
		height: 760,
		ears: [
			{ clip: [0.0659, 0.6581, 0.6286, 0.0205], pivot: [0.3, 0.155] },
			{ clip: [0.057, 0.1517, 0.6572, 0.6198], pivot: [0.672, 0.143] },
		],
		eyes: [0.1208, 0.3359, 0.7699, 0.364],
	},
	crossed: {
		body: crossedBody,
		parts: crossedParts,
		width: 532,
		height: 760,
		ears: [
			{ clip: [0.0766, 0.6282, 0.6071, 0.0253], pivot: [0.331, 0.15] },
			{ clip: [0.0241, 0.0223, 0.678, 0.6768], pivot: [0.784, 0.168] },
		],
		eyes: [0.1135, 0.2513, 0.7539, 0.4053],
	},
	clipboard: {
		body: clipboardBody,
		parts: clipboardParts,
		width: 561,
		height: 760,
		ears: [
			{ clip: [0.0741, 0.6335, 0.6205, 0.0227], pivot: [0.325, 0.145] },
			{ clip: [0.0342, 0.0739, 0.666, 0.6458], pivot: [0.731, 0.165] },
		],
		eyes: [0.1188, 0.2898, 0.7547, 0.3864],
	},
	celebrate: {
		body: celebrateBody,
		parts: celebrateParts,
		width: 556,
		height: 760,
		ears: [
			{ clip: [0.0629, 0.652, 0.6874, 0.022], pivot: [0.31, 0.151] },
			{ clip: [0.0167, 0.1529, 0.7222, 0.5824], pivot: [0.665, 0.131] },
		],
		eyes: null,
	},
} satisfies Record<string, PoseData>;

export type Pose = keyof typeof POSES;
