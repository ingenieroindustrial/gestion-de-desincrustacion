import { useEffect, useRef, useState } from "react";
import { Dialog } from "../../ui/Dialog.tsx";
import { Message } from "../../ui/Message.tsx";

interface DetectedCode {
	rawValue: string;
}
interface BarcodeDetectorLike {
	detect(source: CanvasImageSource): Promise<DetectedCode[]>;
}
type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

/** Decodificador: el nativo del navegador o jsQR cargado solo si hace falta (Safari en iPhone). */
async function makeDecoder(): Promise<(canvas: HTMLCanvasElement) => Promise<string | null>> {
	const Native = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
	if (Native) {
		const detector = new Native({ formats: ["qr_code"] });
		return async (canvas) => (await detector.detect(canvas))[0]?.rawValue ?? null;
	}
	const { default: jsQR } = await import("jsqr");
	return async (canvas) => {
		const context = canvas.getContext("2d", { willReadFrequently: true });
		if (!context) return null;
		const image = context.getImageData(0, 0, canvas.width, canvas.height);
		return (
			jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" })?.data ?? null
		);
	};
}

/** Cámara a pantalla completa que lee el QR del activo (§4.3). */
export function Scanner({
	open,
	onClose,
	onResult,
}: {
	open: boolean;
	onClose: () => void;
	onResult: (text: string) => void;
}) {
	const video = useRef<HTMLVideoElement>(null);
	const [error, setError] = useState<string | null>(null);
	const [ready, setReady] = useState(false);

	useEffect(() => {
		if (!open) return;
		let stream: MediaStream | null = null;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		setError(null);
		setReady(false);
		void (async () => {
			try {
				if (!navigator.mediaDevices?.getUserMedia) throw new Error("sin cámara");
				stream = await navigator.mediaDevices.getUserMedia({
					video: { facingMode: "environment" },
					audio: false,
				});
				if (stopped || !video.current) return;
				video.current.srcObject = stream;
				await video.current.play();
				setReady(true);
				const decode = await makeDecoder();
				const canvas = document.createElement("canvas");
				const tick = async () => {
					if (stopped || !video.current) return;
					const v = video.current;
					if (v.videoWidth > 0) {
						const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
						canvas.width = Math.round(v.videoWidth * scale);
						canvas.height = Math.round(v.videoHeight * scale);
						canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
						const text = await decode(canvas).catch(() => null);
						if (text && !stopped) {
							onResult(text);
							return;
						}
					}
					timer = setTimeout(() => void tick(), 250);
				};
				void tick();
			} catch {
				setError(
					"No se pudo abrir la cámara. Revise el permiso de cámara del navegador o busque el activo por su código.",
				);
			}
		})();
		return () => {
			stopped = true;
			clearTimeout(timer);
			for (const track of stream?.getTracks() ?? []) track.stop();
		};
	}, [open, onResult]);

	return (
		<Dialog
			open={open}
			onClose={onClose}
			title="Escanear el QR del activo"
			description="Apunte la cámara a la etiqueta pegada en la habitación o el equipo."
		>
			<div className="flex flex-col gap-4">
				{error ? (
					<Message tone="fail" title="Cámara no disponible">
						{error}
					</Message>
				) : (
					<div className="relative overflow-hidden rounded-lg bg-night">
						<video
							ref={video}
							muted
							playsInline
							className="aspect-square w-full object-cover"
							aria-label="Vista de la cámara"
						/>
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-[18%] rounded-md border-2 border-paper/90"
						/>
						{!ready && (
							<p className="absolute inset-0 flex items-center justify-center text-paper">
								Abriendo la cámara…
							</p>
						)}
					</div>
				)}
			</div>
		</Dialog>
	);
}
