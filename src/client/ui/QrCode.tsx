import { encode } from "uqr";
import { qrPath } from "../../shared/asset-qr.ts";

/** Código QR en SVG, con margen de 2 módulos y corrección M (aguanta rayones leves). */
export function QrCode({
	value,
	label,
	className,
}: {
	value: string;
	label: string;
	className?: string;
}) {
	const { data, size } = encode(value, { ecc: "M", border: 2 });
	return (
		<svg
			viewBox={`0 0 ${size} ${size}`}
			role="img"
			aria-label={label}
			className={className}
			shapeRendering="crispEdges"
		>
			<rect width={size} height={size} fill="#fff" />
			<path d={qrPath(data)} fill="#000" />
		</svg>
	);
}
