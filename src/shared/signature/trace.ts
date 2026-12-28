/**
 * Pasa la imagen de una firma (foto o escaneo) a trazos vectoriales, en el mismo formato SVG que
 * genera el recuadro de firma (ADR 0048). Así la firma registrada se guarda, se imprime y se verifica
 * igual que una hecha en pantalla, y ninguna imagen llega a D1. Módulo puro: recibe píxeles RGBA.
 */

const INK = "#0F2340";
/** Qué tan oscuro es un punto frente al papel que lo rodea para contar como tinta. */
const THRESHOLD = 0.2;
/** Manchas más pequeñas que esto (en píxeles cuadrados) son ruido del escaneo. */
const MIN_AREA = 4;
const MARGIN = 6;

type Point = [number, number];

/** Papel alrededor de cada punto: el máximo de los promedios por bloques, sin sombras de la foto. */
function paperLevel(gray: Float32Array, width: number, height: number): Float32Array {
	const size = Math.max(8, Math.round(Math.min(width, height) / 5));
	const columns = Math.ceil(width / size);
	const rows = Math.ceil(height / size);
	const blocks = new Float32Array(columns * rows);
	for (let by = 0; by < rows; by++)
		for (let bx = 0; bx < columns; bx++) {
			const values: number[] = [];
			for (let y = by * size; y < Math.min(height, (by + 1) * size); y++)
				for (let x = bx * size; x < Math.min(width, (bx + 1) * size); x++)
					values.push(gray[y * width + x] as number);
			values.sort((a, b) => a - b);
			blocks[by * columns + bx] = values[Math.floor(values.length * 0.85)] ?? 1;
		}
	const at = (bx: number, by: number) =>
		blocks[
			Math.min(rows - 1, Math.max(0, by)) * columns + Math.min(columns - 1, Math.max(0, bx))
		] as number;
	const out = new Float32Array(width * height);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const fx = (x + 0.5) / size - 0.5;
			const fy = (y + 0.5) / size - 0.5;
			const bx = Math.floor(fx);
			const by = Math.floor(fy);
			const tx = fx - bx;
			const ty = fy - by;
			out[y * width + x] =
				(at(bx, by) * (1 - tx) + at(bx + 1, by) * tx) * (1 - ty) +
				(at(bx, by + 1) * (1 - tx) + at(bx + 1, by + 1) * tx) * ty;
		}
	return out;
}

/** Contornos cerrados de la tinta (marching squares) con la posición exacta del borde. */
function contours(ink: Float32Array, width: number, height: number): Point[][] {
	// Un marco vacío alrededor cierra los trazos que tocan el borde de la imagen.
	const at = (x: number, y: number) =>
		x < 0 || y < 0 || x >= width || y >= height ? 0 : (ink[y * width + x] as number);
	const cut = (a: number, b: number) => (THRESHOLD - a) / (b - a);
	const next = new Map<string, { to: string; point: Point }>();
	const link = (from: [string, Point], to: [string, Point]) =>
		next.set(from[0], { to: to[0], point: from[1] });
	for (let y = -1; y < height; y++)
		for (let x = -1; x < width; x++) {
			const a = at(x, y);
			const b = at(x + 1, y);
			const c = at(x + 1, y + 1);
			const d = at(x, y + 1);
			const kind =
				(a >= THRESHOLD ? 8 : 0) |
				(b >= THRESHOLD ? 4 : 0) |
				(c >= THRESHOLD ? 2 : 0) |
				(d >= THRESHOLD ? 1 : 0);
			if (kind === 0 || kind === 15) continue;
			const top = (): [string, Point] => [`h${x},${y}`, [x + cut(a, b), y]];
			const bottom = (): [string, Point] => [`h${x},${y + 1}`, [x + cut(d, c), y + 1]];
			const left = (): [string, Point] => [`v${x},${y}`, [x, y + cut(a, d)]];
			const right = (): [string, Point] => [`v${x + 1},${y}`, [x + 1, y + cut(b, c)]];
			// La tinta queda siempre al mismo lado: cada borde tiene un solo tramo que sale de él.
			if (kind === 1) link(bottom(), left());
			else if (kind === 2) link(right(), bottom());
			else if (kind === 3) link(right(), left());
			else if (kind === 4) link(top(), right());
			else if (kind === 6) link(top(), bottom());
			else if (kind === 7) link(top(), left());
			else if (kind === 8) link(left(), top());
			else if (kind === 9) link(bottom(), top());
			else if (kind === 11) link(right(), top());
			else if (kind === 12) link(left(), right());
			else if (kind === 13) link(bottom(), right());
			else if (kind === 14) link(left(), bottom());
			else if (kind === 5) {
				link(top(), left());
				link(bottom(), right());
			} else {
				link(left(), bottom());
				link(right(), top());
			}
		}
	const loops: Point[][] = [];
	for (const start of next.keys()) {
		const loop: Point[] = [];
		let key = start;
		for (let step = next.get(key); step; step = next.get(key)) {
			next.delete(key);
			loop.push(step.point);
			key = step.to;
		}
		if (loop.length > 2) loops.push(loop);
	}
	return loops;
}

const areaOf = (loop: readonly Point[]) =>
	Math.abs(
		loop.reduce((sum, [x, y], i) => {
			const [nx, ny] = loop[(i + 1) % loop.length] as Point;
			return sum + x * ny - nx * y;
		}, 0) / 2,
	);

/** Douglas-Peucker: quita los puntos que no cambian la forma. */
function simplify(points: readonly Point[], tolerance: number): Point[] {
	const keep = new Uint8Array(points.length);
	keep[0] = 1;
	keep[points.length - 1] = 1;
	const pending: [number, number][] = [[0, points.length - 1]];
	for (let range = pending.pop(); range; range = pending.pop()) {
		const [from, to] = range;
		const [ax, ay] = points[from] as Point;
		const [bx, by] = points[to] as Point;
		const length = Math.hypot(bx - ax, by - ay);
		let far = 0;
		let index = -1;
		for (let i = from + 1; i < to; i++) {
			const [x, y] = points[i] as Point;
			const distance =
				length === 0
					? Math.hypot(x - ax, y - ay)
					: Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length;
			if (distance > far) {
				far = distance;
				index = i;
			}
		}
		if (index < 0 || far <= tolerance) continue;
		keep[index] = 1;
		pending.push([from, index], [index, to]);
	}
	return points.filter((_, i) => keep[i]);
}

/** Firma en SVG, recortada a la tinta; `null` si la imagen no tiene trazos. */
export function traceSignature(
	pixels: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number,
): string | null {
	const gray = new Float32Array(width * height);
	for (let i = 0; i < gray.length; i++) {
		const alpha = (pixels[i * 4 + 3] as number) / 255;
		const light =
			(0.299 * (pixels[i * 4] as number) +
				0.587 * (pixels[i * 4 + 1] as number) +
				0.114 * (pixels[i * 4 + 2] as number)) /
			255;
		// Lo transparente es papel blanco.
		gray[i] = light * alpha + (1 - alpha);
	}
	const paper = paperLevel(gray, width, height);
	const ink = gray.map((g, i) => Math.max(0, 1 - g / Math.max(0.05, paper[i] as number)));
	const loops = contours(ink, width, height).filter((l) => areaOf(l) >= MIN_AREA);
	if (loops.length === 0) return null;
	const xs = loops.flatMap((l) => l.map((p) => p[0]));
	const ys = loops.flatMap((l) => l.map((p) => p[1]));
	const min = (v: readonly number[]) => v.reduce((a, b) => Math.min(a, b), Infinity);
	const max = (v: readonly number[]) => v.reduce((a, b) => Math.max(a, b), -Infinity);
	const left = min(xs) - MARGIN;
	const top = min(ys) - MARGIN;
	const round = (n: number) => Math.round(n * 10) / 10;
	const d = loops
		.map((loop) => {
			const points = simplify([...loop, loop[0] as Point], 0.15).slice(0, -1);
			return `M${points.map(([x, y]) => `${round(x - left)} ${round(y - top)}`).join("L")}Z`;
		})
		.join("");
	const w = Math.ceil(max(xs) - left + MARGIN);
	const h = Math.ceil(max(ys) - top + MARGIN);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill="${INK}" stroke="none"><path fill-rule="evenodd" d="${d}"/></svg>`;
}
