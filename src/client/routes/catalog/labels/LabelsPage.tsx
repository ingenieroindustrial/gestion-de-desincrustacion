import { ArrowLeftIcon, PrinterIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { assetQrUrl } from "../../../../shared/asset-qr.ts";
import { formatInteger } from "../../../../shared/format.ts";
import logoUrl from "../../../assets/logo-medical.png";
import { api } from "../../../lib/api.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { EmptyState, Message } from "../../../ui/Message.tsx";
import { QrCode } from "../../../ui/QrCode.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { Select } from "../../../ui/Select.tsx";
import { type Asset, byId, type Site, type Unit, useCatalogList } from "../api.ts";

type ClassFilter = "room" | "equipment" | "all";
type LabelSize = "large" | "small";

/** Formatos sobre A4 con 10 mm de margen (190 × 277 mm útiles). */
const FORMATS: Record<LabelSize, { cols: number; rows: number; label: string }> = {
	large: { cols: 2, rows: 4, label: "Grande, 8 por hoja" },
	small: { cols: 3, rows: 8, label: "Pequeña, 24 por hoja" },
};

/** Hoja de etiquetas QR por servicio (§4.1), lista para imprimir o guardar como PDF. */
export function LabelsPage() {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const [siteId, setSiteId] = useState("");
	const [unitId, setUnitId] = useState("");
	const [assetClass, setAssetClass] = useState<ClassFilter>("room");
	const [size, setSize] = useState<LabelSize>("large");

	const params = new URLSearchParams();
	if (siteId) params.set("siteId", siteId);
	if (unitId) params.set("unitId", unitId);
	if (assetClass !== "all") params.set("class", assetClass);
	const search = params.toString();
	const assets = useQuery({
		queryKey: ["catalog", "assets", `labels:${search}`],
		queryFn: () => api<Asset[]>(`/catalog/assets?${search}`),
		enabled: Boolean(siteId || unitId),
	});

	const unitById = byId(units.data);
	const siteById = byId(sites.data);
	const unitOptions = (units.data ?? [])
		.filter((u) => !siteId || u.siteId === siteId)
		.map((u) => ({ value: u.id, label: u.name }));

	const format = FORMATS[size];
	const perSheet = format.cols * format.rows;
	const list = useMemo(
		() =>
			[...(assets.data ?? [])].sort(
				(a, b) =>
					(unitById.get(a.unitId)?.name ?? "").localeCompare(
						unitById.get(b.unitId)?.name ?? "",
						"es",
					) || a.code.localeCompare(b.code, "es", { numeric: true }),
			),
		[assets.data, unitById],
	);
	const sheets = Array.from({ length: Math.ceil(list.length / perSheet) }, (_, i) =>
		list.slice(i * perSheet, (i + 1) * perSheet),
	);
	const origin = window.location.origin;

	const renderSheets = (pages: Asset[][], preview: boolean) => {
		return (
			<div className={cx("flex flex-col items-start", preview && "gap-6")}>
				{pages.map((sheet, i) => (
					<div
						key={i}
						{...(preview
							? { role: "group", "aria-label": `Hoja ${i + 1} de ${pages.length}` }
							: { "aria-hidden": true })}
						className={cx(
							"label-sheet grid shrink-0 bg-white",
							preview && "shadow-(--shadow-raised)",
						)}
						style={{
							gridTemplateColumns: `repeat(${format.cols}, 1fr)`,
							gridTemplateRows: `repeat(${format.rows}, 1fr)`,
						}}
					>
						{sheet.map((a) => {
							const unit = unitById.get(a.unitId);
							const site = siteById.get(a.siteId);
							return (
								<Label
									key={a.id}
									size={size}
									url={assetQrUrl(origin, a.qrToken)}
									code={a.code}
									name={a.name}
									place={[unit?.name, site?.name.replace(/^Sede /, "")].filter(Boolean).join(" · ")}
									room={a.roomCode}
								/>
							);
						})}
					</div>
				))}
			</div>
		);
	};

	return (
		<section aria-labelledby="etiquetas-titulo" className="flex flex-col gap-6">
			<div className="flex flex-col gap-2 print:hidden">
				<Link
					to="/catalogo/activos"
					className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-brand"
				>
					<ArrowLeftIcon aria-hidden="true" size={16} />
					Volver a Activos
				</Link>
				<h2 id="etiquetas-titulo" className="text-xl font-semibold text-ink">
					Etiquetas QR
				</h2>
				<p className="max-w-prose text-sm text-graphite">
					Elige la sede o el servicio e imprime en A4 al 100 %, sin ajustar a la página. Para un
					PDF, elige «Guardar como PDF» en el cuadro de impresión. El operario escanea el QR para
					abrir la orden del activo.
				</p>
			</div>

			<div className="controls flex flex-wrap items-end gap-4 print:hidden">
				<Select
					label="Sede"
					placeholder="Elige una sede"
					options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
					value={siteId}
					onChange={(e) => {
						setSiteId(e.target.value);
						setUnitId("");
					}}
				/>
				<Select
					label="Servicio"
					placeholder="Todos los servicios"
					options={unitOptions}
					value={unitId}
					onChange={(e) => setUnitId(e.target.value)}
				/>
				<Segmented
					legend="Activos"
					value={assetClass}
					onChange={setAssetClass}
					options={[
						{ value: "room", label: "Habitaciones" },
						{ value: "equipment", label: "Equipos" },
						{ value: "all", label: "Todos" },
					]}
				/>
				<Segmented
					legend="Tamaño"
					value={size}
					onChange={setSize}
					options={[
						{ value: "large", label: "Grande" },
						{ value: "small", label: "Pequeña" },
					]}
				/>
			</div>

			{!siteId && !unitId ? (
				<EmptyState title="Elige una sede para ver las etiquetas">
					Puedes limitar la hoja a un servicio y a habitaciones o equipos.
				</EmptyState>
			) : assets.isPending ? (
				<p className="text-sm text-graphite">Cargando activos…</p>
			) : assets.isError ? (
				<Message tone="fail" title="No se pudieron cargar los activos">
					Revisa la conexión e intenta de nuevo.
				</Message>
			) : list.length === 0 ? (
				<EmptyState title="No hay activos con esos filtros">
					Cambia el servicio o la clase de activo.
				</EmptyState>
			) : (
				<>
					<div className="controls flex flex-wrap items-center gap-4 print:hidden">
						<Button onClick={() => window.print()}>
							<PrinterIcon aria-hidden="true" size={18} />
							Imprimir {formatInteger(list.length)} etiquetas
						</Button>
						<p className="text-sm text-graphite">
							{format.label}: {formatInteger(sheets.length)}{" "}
							{sheets.length === 1 ? "hoja" : "hojas"} A4.
						</p>
					</div>
					<div
						tabIndex={0}
						role="region"
						aria-label="Vista previa de las hojas"
						className="-mx-4 overflow-x-auto bg-paper-sunk px-4 py-6 focus-visible:outline-2 focus-visible:outline-ink md:-mx-8 md:px-8"
					>
						{renderSheets(sheets, true)}
					</div>
					{createPortal(
						<div className="label-print-root hidden print:block">
							{renderSheets(sheets, false)}
						</div>,
						document.body,
					)}
				</>
			)}
		</section>
	);
}

function Label({
	size,
	url,
	code,
	name,
	place,
	room,
}: {
	size: LabelSize;
	url: string;
	code: string;
	name: string;
	place: string;
	room: string | null;
}) {
	const large = size === "large";
	return (
		<div
			className={cx(
				"flex items-center overflow-hidden border border-dashed border-rule text-black",
				large ? "gap-[4mm] p-[5mm]" : "gap-[2.5mm] p-[2.5mm]",
			)}
		>
			<QrCode
				value={url}
				label={`QR del activo ${code}`}
				className={cx("shrink-0", large ? "size-[40mm]" : "size-[27mm]")}
			/>
			<div className="flex min-w-0 flex-col gap-[1mm]">
				{large && <img src={logoUrl} alt="" className="mb-[1mm] h-[6mm] w-auto self-start" />}
				<p
					className={cx(
						"font-mono leading-tight font-bold tracking-tight break-all",
						large ? "text-[15pt]" : "text-[10pt]",
					)}
				>
					{code}
				</p>
				<p className={cx("leading-snug", large ? "text-[10pt]" : "line-clamp-2 text-[7pt]")}>
					{name}
				</p>
				<p className={cx("leading-snug text-[#333]", large ? "text-[8.5pt]" : "text-[6.5pt]")}>
					{place}
					{room ? ` · Hab. ${room}` : ""}
				</p>
			</div>
		</div>
	);
}
