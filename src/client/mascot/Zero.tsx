import { type CSSProperties, useEffect, useState } from "react";
import { cx } from "../ui/cx.ts";
import { type Pose, POSES } from "./poses.ts";

const pct = (n: number) => `${n * 100}%`;
const inset = (clip: readonly number[]) => `inset(${clip.map(pct).join(" ")})`;

/**
 * Zero en una pose. Entra, respira, mueve las orejas y parpadea durante menos de cinco segundos
 * y queda quieto (WCAG 2.2.2); al pasar el puntero o tocarlo se mueve otra vez. Es decorativo:
 * lo que explica va siempre en texto.
 */
export function Zero({ pose, className }: { pose: Pose; className?: string }) {
	const { body, parts, width, height, ears, eyes } = POSES[pose];
	const [turn, setTurn] = useState(0);
	const [ready, setReady] = useState(false);
	useEffect(() => setReady(false), [pose]);
	return (
		<div
			aria-hidden="true"
			data-pose={pose}
			className={cx("zero", ready && "zero-ready", className)}
			style={{ aspectRatio: `${width} / ${height}` }}
			onPointerEnter={() => setTurn((n) => n + 1)}
		>
			<div key={`${pose}-${turn}`} className="zero-figure">
				{ears.map((ear, i) => (
					<img
						key={ear.clip.join()}
						src={parts}
						alt=""
						draggable={false}
						className="zero-ear"
						style={
							{
								clipPath: inset(ear.clip),
								transformOrigin: ear.pivot.map(pct).join(" "),
								"--side": i === 0 ? 1 : -1,
							} as CSSProperties
						}
					/>
				))}
				<img src={body} alt="" draggable={false} onLoad={() => setReady(true)} />
				{eyes && (
					<img
						src={parts}
						alt=""
						draggable={false}
						className="zero-lids"
						style={{ clipPath: inset(eyes) }}
					/>
				)}
			</div>
		</div>
	);
}
