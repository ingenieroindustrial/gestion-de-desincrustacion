import {
	ArchiveIcon,
	ArrowCounterClockwiseIcon,
	PencilSimpleIcon,
	PlusIcon,
} from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { signerInput } from "../../../shared/signature/schemas.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { FileButton, XLSX_ACCEPT } from "../../ui/FileButton.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { Checkbox } from "../../ui/Select.tsx";
import { SIGNERS_KEY, type Signer, signatureSrc } from "../round/api.ts";
import { SignaturePad, type SignaturePadHandle } from "../round/SignaturePad.tsx";
import { readSignatureSheet } from "./signer-excel.ts";
import { traceImage } from "./trace-image.ts";

/** Firmas de los biomédicos que entregan y revisan la ronda (ADR 0048). */

const problemOf = (error: unknown) =>
	error instanceof ApiProblem
		? error.problem
		: { title: "No se pudo guardar", detail: "Intenta de nuevo." };

function SignaturePreview({ svg, alt }: { svg: string; alt: string }) {
	return (
		<img
			src={signatureSrc(svg)}
			alt={alt}
			className="h-28 w-full rounded-sm border border-rule bg-white object-contain p-2"
		/>
	);
}

function SignerForm({
	signer,
	onClose,
	onSaved,
}: {
	signer: Signer | null;
	onClose: () => void;
	onSaved: (name: string) => void;
}) {
	const [fullName, setFullName] = useState(signer?.fullName ?? "");
	const [jobTitle, setJobTitle] = useState(signer?.jobTitle ?? "");
	const [canReview, setCanReview] = useState(signer?.canReview ?? false);
	const [svg, setSvg] = useState(signer?.signatureSvg ?? "");
	const [drawing, setDrawing] = useState(false);
	const [errors, setErrors] = useState<Record<string, string | undefined>>({});
	const pad = useRef<SignaturePadHandle>(null);
	const save = useMutation({
		mutationFn: (body: unknown) =>
			signer
				? api<Signer>(`/signers/${signer.id}`, { method: "PATCH", body })
				: api<Signer>("/signers", { method: "POST", body }),
		onSuccess: (saved) => onSaved(saved.fullName),
		onError: (error) => {
			if (error instanceof ApiProblem) setErrors({ fullName: error.fieldError("fullName") });
		},
	});

	function submit(event: FormEvent) {
		event.preventDefault();
		const parsed = signerInput.safeParse({
			fullName,
			jobTitle,
			canReview,
			signatureSvg: drawing ? (pad.current?.export()?.svg ?? "") : svg,
		});
		if (parsed.success) {
			setErrors({});
			save.mutate(parsed.data);
			return;
		}
		const issues = parsed.error.flatten().fieldErrors;
		setErrors({
			fullName: issues.fullName?.[0],
			jobTitle: issues.jobTitle?.[0],
			signature: issues.signatureSvg && "Sube la imagen de la firma o dibújala.",
		});
	}

	async function upload(file: File) {
		const traced = await traceImage(file);
		setErrors(
			traced
				? {}
				: { signature: "No se ve una firma en la imagen. Usa tinta oscura sobre papel blanco." },
		);
		if (!traced) return;
		setSvg(traced);
		setDrawing(false);
	}

	return (
		<form className="flex flex-col gap-5" onSubmit={submit} noValidate>
			<Field
				label="Nombre completo"
				value={fullName}
				autoComplete="off"
				onChange={(e) => setFullName(e.target.value)}
				error={errors.fullName}
			/>
			<Field
				label="Cargo (opcional)"
				value={jobTitle}
				autoComplete="off"
				onChange={(e) => setJobTitle(e.target.value)}
				error={errors.jobTitle}
			/>
			<Checkbox
				label="Puede firmar en «Revisado por»"
				hint="Solo las personas marcadas salen en la lista de quien revisa."
				checked={canReview}
				onChange={setCanReview}
			/>
			<fieldset className="flex flex-col gap-3">
				<legend className="mb-1.5 text-sm font-semibold">Firma</legend>
				{drawing ? (
					<SignaturePad ref={pad} label="Firma del biomédico" onInkChange={() => undefined} />
				) : (
					svg && <SignaturePreview svg={svg} alt={`Firma de ${fullName || "la persona"}`} />
				)}
				<div className="controls flex flex-wrap gap-3">
					<FileButton
						variant="secondary"
						accept="image/png,image/jpeg,image/webp"
						onFile={(file) => void upload(file)}
					>
						Subir imagen
					</FileButton>
					<Button
						type="button"
						variant="secondary"
						icon={<PencilSimpleIcon size={18} />}
						onClick={() => setDrawing(!drawing)}
					>
						{drawing ? "Cancelar dibujo" : "Dibujar"}
					</Button>
				</div>
				{errors.signature && (
					<p role="alert" className="text-xs font-semibold text-fail">
						{errors.signature}
					</p>
				)}
			</fieldset>
			{save.error && (
				<Message tone="fail" title={problemOf(save.error).title}>
					{problemOf(save.error).detail}
				</Message>
			)}
			<div className="controls flex gap-3">
				<Button type="submit" disabled={save.isPending}>
					{save.isPending ? "Guardando…" : "Guardar"}
				</Button>
				<Button type="button" variant="quiet" onClick={onClose}>
					Cancelar
				</Button>
			</div>
		</form>
	);
}

type Review = { ready: { fullName: string; signatureSvg: string }[]; missing: string[] };

export function SignersTab() {
	const client = useQueryClient();
	const [archived, setArchived] = useState(false);
	const [editing, setEditing] = useState<Signer | "new" | null>(null);
	const [reading, setReading] = useState(false);
	const [review, setReview] = useState<Review | null>(null);
	const [notice, setNotice] = useState<{
		tone: "ok" | "fail";
		title: string;
		detail?: string;
	} | null>(null);
	const list = useQuery({
		queryKey: [...SIGNERS_KEY, "admin", archived],
		queryFn: () => api<{ items: Signer[] }>(`/signers${archived ? "?includeArchived=1" : ""}`),
	});
	const refresh = () => client.invalidateQueries({ queryKey: SIGNERS_KEY });
	const fail = (error: unknown) => setNotice({ tone: "fail", ...problemOf(error) });
	const toggle = useMutation({
		mutationFn: (s: Signer) =>
			api<Signer>(`/signers/${s.id}/${s.active ? "archive" : "restore"}`, { method: "POST" }),
		onSuccess: async (s) => {
			setNotice({ tone: "ok", title: `Se ${s.active ? "restauró" : "archivó"} «${s.fullName}».` });
			await refresh();
		},
		onError: fail,
	});
	const load = useMutation({
		mutationFn: (signers: Review["ready"]) =>
			api<{ created: number; updated: number }>("/signers/import", {
				method: "POST",
				body: { signers },
			}),
		onSuccess: async (r) => {
			setReview(null);
			setNotice({
				tone: "ok",
				title: "Firmas importadas",
				detail: `${r.created} nuevas y ${r.updated} actualizadas.`,
			});
			await refresh();
		},
		onError: fail,
	});

	async function read(file: File) {
		setReading(true);
		setNotice(null);
		setReview(null);
		try {
			const next: Review = { ready: [], missing: [] };
			for (const row of await readSignatureSheet(await file.arrayBuffer())) {
				const signatureSvg = row.image && (await traceImage(row.image));
				if (signatureSvg) next.ready.push({ fullName: row.fullName, signatureSvg });
				else next.missing.push(row.fullName);
			}
			if (next.ready.length > 0) setReview(next);
			else
				setNotice({
					tone: "fail",
					title: "El archivo no trae firmas",
					detail: "Usa una hoja «Firmas» con el nombre y, en la misma fila, la imagen de la firma.",
				});
		} catch {
			setNotice({
				tone: "fail",
				title: "No se pudo leer el archivo",
				detail: "Guárdalo como Excel (.xlsx) e intenta de nuevo.",
			});
		} finally {
			setReading(false);
		}
	}

	const cards = (children: ReactNode) => (
		<ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>
	);

	return (
		<section aria-labelledby="firmas-titulo" className="flex flex-col gap-5">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h2 id="firmas-titulo" className="text-lg font-semibold">
						Firmas de biomédicos
					</h2>
					<p className="max-w-prose text-sm text-graphite">
						Quien entrega y quien revisa la ronda elige su nombre y la firma se pone sola. En
						«Revisado por» solo salen las personas marcadas para revisar. Quien recibe siempre firma
						a mano.
					</p>
				</div>
				<div className="controls flex flex-wrap items-center gap-3">
					<Checkbox label="Mostrar archivadas" checked={archived} onChange={setArchived} />
					<FileButton
						variant="secondary"
						accept={XLSX_ACCEPT}
						disabled={reading}
						onFile={(file) => void read(file)}
					>
						Importar de Excel
					</FileButton>
					<Button
						variant="secondary"
						icon={<PlusIcon size={16} />}
						onClick={() => {
							setNotice(null);
							setEditing("new");
						}}
					>
						Agregar firma
					</Button>
				</div>
			</div>

			<div aria-live="polite" className="flex flex-col gap-4 empty:hidden">
				{reading && <p className="font-semibold">Leyendo las firmas…</p>}
				{notice && (
					<Message tone={notice.tone} title={notice.title}>
						{notice.detail}
					</Message>
				)}
			</div>
			{review && (
				<div className="flex flex-col gap-4 rounded-md border border-control p-5">
					<div>
						<h3 className="font-semibold">Revisa antes de importar</h3>
						<p className="max-w-prose text-sm text-graphite">
							Confirma que cada firma corresponde al nombre. Si el nombre ya existe, se reemplaza su
							firma.
						</p>
					</div>
					{review.missing.length > 0 && (
						<Message tone="caution" title="Sin firma legible">
							{review.missing.join(", ")}. Agrégalas después con «Agregar firma».
						</Message>
					)}
					{cards(
						review.ready.map((s) => (
							<li key={s.fullName} className="flex flex-col gap-2">
								<SignaturePreview svg={s.signatureSvg} alt={`Firma de ${s.fullName}`} />
								<p className="text-sm font-semibold">{s.fullName}</p>
							</li>
						)),
					)}
					<div className="controls flex gap-3">
						<Button onClick={() => load.mutate(review.ready)} disabled={load.isPending}>
							{load.isPending
								? "Importando…"
								: `Importar ${review.ready.length} ${review.ready.length === 1 ? "firma" : "firmas"}`}
						</Button>
						<Button variant="quiet" onClick={() => setReview(null)}>
							Cancelar
						</Button>
					</div>
				</div>
			)}

			{list.isPending && <p className="text-graphite">Cargando firmas…</p>}
			{list.error && (
				<Message tone="fail" title="No se pudieron cargar las firmas">
					{problemOf(list.error).detail}
				</Message>
			)}
			{list.data?.items.length === 0 && !review && (
				<EmptyState title="Aún no hay firmas registradas">
					Mientras tanto, quien entrega firma a mano y nadie puede revisar. Impórtalas del Excel o
					agrégalas una por una.
				</EmptyState>
			)}
			{cards(
				list.data?.items.map((s) => (
					<li key={s.id} className="surface flex flex-col gap-3 rounded-md p-4">
						<SignaturePreview svg={s.signatureSvg} alt={`Firma de ${s.fullName}`} />
						<div className={cx(!s.active && "text-graphite")}>
							<p className="font-semibold">
								{s.fullName}
								{!s.active && <span className="ml-2 text-xs">(archivada)</span>}
							</p>
							<p className="text-sm text-graphite">{s.jobTitle ?? "Sin cargo"}</p>
							{s.canReview && <p className="text-sm font-semibold text-ok">Entrega y revisa</p>}
						</div>
						<div className="controls mt-auto flex gap-1">
							{s.active && (
								<Button
									variant="quiet"
									icon={<PencilSimpleIcon size={16} />}
									aria-label={`Editar ${s.fullName}`}
									onClick={() => {
										setNotice(null);
										setEditing(s);
									}}
								>
									Editar
								</Button>
							)}
							<Button
								variant="quiet"
								icon={
									s.active ? <ArchiveIcon size={16} /> : <ArrowCounterClockwiseIcon size={16} />
								}
								aria-label={`${s.active ? "Archivar" : "Restaurar"} ${s.fullName}`}
								disabled={toggle.isPending}
								onClick={() => toggle.mutate(s)}
							>
								{s.active ? "Archivar" : "Restaurar"}
							</Button>
						</div>
					</li>
				)),
			)}

			<Dialog
				open={editing !== null}
				onClose={() => setEditing(null)}
				title={editing === "new" ? "Agregar firma" : "Editar firma"}
			>
				{editing && (
					<SignerForm
						signer={editing === "new" ? null : editing}
						onClose={() => setEditing(null)}
						onSaved={(name) => {
							setEditing(null);
							setNotice({ tone: "ok", title: `Se guardó la firma de «${name}».` });
							void refresh();
						}}
					/>
				)}
			</Dialog>
		</section>
	);
}
