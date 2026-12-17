import { FileArrowUpIcon, QrCodeIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Role } from "../../../shared/auth/roles.ts";
import { formatDate, formatInteger } from "../../../shared/format.ts";
import {
	ASSET_STATUS_LABELS,
	RISK_LEVEL_LABELS,
	ROOM_KIND_LABELS,
	ROOM_KIND_VALUES,
	RISK_LEVELS,
} from "../../../shared/schemas/catalog-input.ts";
import { queryClient } from "../../auth/session.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button, buttonClasses } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Message } from "../../ui/Message.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Checkbox, Select } from "../../ui/Select.tsx";
import {
	type Asset,
	type AssetType,
	byId,
	type Crew,
	type Floor,
	type Luminometer,
	type Product,
	type Protocol,
	type Site,
	type SwabLot,
	type Template,
	type Unit,
	useCatalogList,
} from "./api.ts";
import { formatWorkDays } from "./format.ts";
import { type Option, ResourceSection } from "./ResourceSection.tsx";

const can = (roles: Role[], allowed: Role[]) => roles.some((r) => allowed.includes(r));
const opts = <T extends { id: string }>(rows: T[] | undefined, label: (r: T) => string): Option[] =>
	(rows ?? []).map((r) => ({ value: r.id, label: label(r) }));
const EXAMPLE = "EJEMPLO — validar con el Comité de Infecciones";

function Example() {
	return (
		<span className="ml-2 rounded-xs border border-caution/40 bg-caution-wash px-1.5 py-0.5 text-2xs font-semibold text-caution">
			{EXAMPLE}
		</span>
	);
}

export function StructureSection({ roles }: { roles: Role[] }) {
	const canWrite = can(roles, ["admin"]);
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const floors = useCatalogList<Floor>("floors", "/catalog/floors");
	const siteName = byId(sites.data);
	const floorById = byId(floors.data);
	const siteOptions = opts(sites.data, (s) => s.name);

	return (
		<div className="flex flex-col gap-10">
			<ResourceSection<Site>
				title="Sedes"
				noun="sede"
				path="/catalog/sites"
				queryKey="sites"
				canWrite={canWrite}
				rowName={(r) => r.name}
				columns={[
					{ header: "Sede", cell: (r) => <span className="font-semibold">{r.name}</span> },
					{ header: "Dirección", cell: (r) => r.address ?? "—" },
				]}
				fields={[
					{ name: "name", label: "Nombre", kind: "text" },
					{ name: "address", label: "Dirección (opcional)", kind: "text", optional: true },
				]}
			/>
			<ResourceSection<Floor>
				title="Pisos"
				noun="piso"
				path="/catalog/floors"
				queryKey="floors"
				canWrite={canWrite}
				rowName={(r) => `${r.name} · ${siteName.get(r.siteId)?.name ?? ""}`}
				columns={[
					{ header: "Piso", cell: (r) => <span className="font-semibold">{r.name}</span> },
					{ header: "Sede", cell: (r) => siteName.get(r.siteId)?.name ?? "—" },
					{ header: "Edificio", cell: (r) => r.building ?? "—" },
					{ header: "Nivel", cell: (r) => r.level, className: "font-mono tabular-nums" },
				]}
				fields={[
					{ name: "siteId", label: "Sede", kind: "select", options: siteOptions },
					{ name: "name", label: "Nombre", kind: "text", hint: "Por ejemplo, Piso 3." },
					{ name: "building", label: "Edificio o torre (opcional)", kind: "text", optional: true },
					{ name: "level", label: "Nivel", kind: "number", hint: "Número para ordenar los pisos." },
				]}
			/>
			<ResourceSection<Unit>
				title="Servicios"
				noun="servicio"
				description="La ventana horaria y los días que se evitan los usa el plan masivo al repartir la programación."
				path="/catalog/units"
				queryKey="units"
				canWrite={canWrite}
				rowName={(r) => r.name}
				defaults={{
					windowStart: "07:00",
					windowEnd: "19:00",
					skipSundays: true,
					skipHolidays: true,
				}}
				columns={[
					{ header: "Servicio", cell: (r) => <span className="font-semibold">{r.name}</span> },
					{
						header: "Ubicación",
						cell: (r) =>
							`${siteName.get(r.siteId)?.name ?? ""} · ${floorById.get(r.floorId)?.name ?? ""}`,
					},
					{ header: "Riesgo", cell: (r) => RISK_LEVEL_LABELS[r.riskLevel] },
					{
						header: "Ventana",
						cell: (r) => `${r.windowStart}–${r.windowEnd}`,
						className: "font-mono tabular-nums whitespace-nowrap",
					},
					{
						header: "Programa",
						cell: (r) =>
							[!r.skipSundays && "domingos", !r.skipHolidays && "festivos"].filter(Boolean).length
								? `También ${[!r.skipSundays && "domingos", !r.skipHolidays && "festivos"].filter(Boolean).join(" y ")}`
								: "Lunes a sábado hábiles",
					},
				]}
				fields={[
					{ name: "name", label: "Nombre", kind: "text" },
					{
						name: "floorId",
						label: "Piso",
						kind: "select",
						options: opts(floors.data, (f) => `${siteName.get(f.siteId)?.name ?? ""} · ${f.name}`),
					},
					{
						name: "riskLevel",
						label: "Nivel de riesgo",
						kind: "select",
						options: RISK_LEVELS.map((v) => ({ value: v, label: RISK_LEVEL_LABELS[v] })),
					},
					{ name: "windowStart", label: "Ventana desde", kind: "time", hint: "Hora de 24 h." },
					{ name: "windowEnd", label: "Ventana hasta", kind: "time", hint: "Hora de 24 h." },
					{ name: "skipSundays", label: "No programar los domingos", kind: "checkbox" },
					{
						name: "skipHolidays",
						label: "No programar los festivos de Colombia",
						kind: "checkbox",
					},
				]}
			/>
		</div>
	);
}

export function AssetsSection({ roles }: { roles: Role[] }) {
	const canWrite = can(roles, ["admin"]);
	const [assetClass, setAssetClass] = useState<"room" | "equipment">("room");
	const [unitId, setUnitId] = useState("");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const types = useCatalogList<AssetType>("asset-types", "/catalog/asset-types");
	const rooms = useQuery({
		queryKey: ["catalog", "assets", "class=room"],
		queryFn: () => api<Asset[]>("/catalog/assets?class=room"),
	});
	const unitById = byId(units.data);
	const typeById = byId(types.data);
	const unitOptions = opts(units.data, (u) => u.name);
	const isRoom = assetClass === "room";

	return (
		<ResourceSection<Asset>
			key={assetClass}
			title={isRoom ? "Habitaciones" : "Equipos biomédicos"}
			noun={isRoom ? "habitación" : "equipo"}
			description={
				isRoom
					? "Cada habitación tiene su código QR. Los equipos ubicados en ella se revisan en la misma orden (ADR 0018)."
					: "Ubique en una habitación los equipos que viven en ella; los demás conservan su propia orden."
			}
			path="/catalog/assets"
			queryKey="assets"
			search={[`class=${assetClass}`, unitId ? `unitId=${unitId}` : ""].filter(Boolean).join("&")}
			canWrite={canWrite}
			rowName={(r) => r.code}
			defaults={{ unitId, status: "active" }}
			fixedOnCreate={{ class: assetClass }}
			toolbar={
				<div className="flex flex-wrap items-end gap-3">
					<Segmented
						legend="Clase"
						value={assetClass}
						onChange={setAssetClass}
						options={[
							{ value: "room", label: "Habitaciones" },
							{ value: "equipment", label: "Equipos" },
						]}
					/>
					<Select
						label="Servicio"
						options={unitOptions}
						placeholder="Todos"
						value={unitId}
						onChange={(e) => setUnitId(e.target.value)}
					/>
					<Link to="/catalogo/etiquetas" className={cx(buttonClasses("quiet"), "gap-2")}>
						<QrCodeIcon aria-hidden="true" size={18} />
						Imprimir etiquetas QR
					</Link>
					{canWrite && (
						<Link to="/catalogo/importar" className={cx(buttonClasses("quiet"), "gap-2")}>
							<FileArrowUpIcon aria-hidden="true" size={18} />
							Importar desde Excel
						</Link>
					)}
				</div>
			}
			columns={[
				{
					header: "Código",
					cell: (r) => <span className="font-mono font-semibold">{r.code}</span>,
				},
				{ header: "Nombre", cell: (r) => r.name },
				{ header: "Servicio", cell: (r) => unitById.get(r.unitId)?.name ?? "—" },
				{ header: "Tipo", cell: (r) => typeById.get(r.assetTypeId)?.name ?? "—" },
				isRoom
					? {
							header: "Equipos",
							cell: (r) => formatInteger(r.equipmentCount),
							className: "font-mono tabular-nums",
						}
					: {
							header: "Habitación",
							cell: (r) =>
								r.roomCode ? (
									<span className="font-mono">{r.roomCode}</span>
								) : (
									"Sin habitación fija"
								),
						},
				{
					header: "Estado",
					cell: (r) => (
						<span className={r.status === "active" ? "text-ok" : "font-semibold text-caution"}>
							{ASSET_STATUS_LABELS[r.status]}
						</span>
					),
				},
			]}
			fields={[
				{
					name: "code",
					label: "Código",
					kind: "text",
					mono: true,
					hint: "Se guarda en mayúsculas.",
				},
				{ name: "name", label: "Nombre", kind: "text" },
				{ name: "unitId", label: "Servicio", kind: "select", options: unitOptions },
				{
					name: "assetTypeId",
					label: "Tipo de activo",
					kind: "select",
					options: (types.data ?? [])
						.filter((t) => t.class === assetClass)
						.map((t) => ({ value: t.id, label: t.name })),
				},
				{
					name: "roomKind",
					label: "Tipo de habitación",
					kind: "select",
					optional: true,
					options: ROOM_KIND_VALUES.map((v) => ({ value: v, label: ROOM_KIND_LABELS[v] })),
					visible: () => isRoom,
				},
				{
					name: "bedCount",
					label: "Camas",
					kind: "number",
					optional: true,
					visible: () => isRoom,
				},
				{
					name: "roomId",
					label: "Habitación donde está",
					kind: "select",
					optional: true,
					placeholder: "Sin habitación fija",
					options: (rooms.data ?? []).map((r) => ({
						value: r.id,
						label: `${r.code} · ${unitById.get(r.unitId)?.name ?? ""}`,
					})),
					visible: () => !isRoom,
				},
				{ name: "serial", label: "Serial", kind: "text", optional: true, visible: () => !isRoom },
				{
					name: "fixedAssetNumber",
					label: "N.º de activo fijo",
					kind: "text",
					optional: true,
					visible: () => !isRoom,
				},
				{ name: "brand", label: "Marca", kind: "text", optional: true, visible: () => !isRoom },
				{ name: "model", label: "Modelo", kind: "text", optional: true, visible: () => !isRoom },
				{
					name: "criticality",
					label: "Criticidad",
					kind: "text",
					optional: true,
					visible: () => !isRoom,
				},
				{
					name: "status",
					label: "Estado",
					kind: "select",
					options: (["active", "out_of_service", "retired"] as const).map((v) => ({
						value: v,
						label: ASSET_STATUS_LABELS[v],
					})),
					hint: "Un equipo «No apto» en la verificación biomédica pasa solo a Fuera de servicio.",
				},
			]}
		/>
	);
}

export function TypesSection({ roles }: { roles: Role[] }) {
	const canWrite = can(roles, ["admin", "quality"]);
	const templates = useCatalogList<Template>(
		"checkpoint-templates",
		"/catalog/checkpoint-templates",
	);
	const protocols = useCatalogList<Protocol>("protocols", "/catalog/protocols");
	const templateById = byId(templates.data);
	const protocolById = byId(protocols.data);
	return (
		<ResourceSection<AssetType>
			title="Tipos de activo"
			noun="tipo"
			description="Cada tipo define su plantilla de puntos de control, su protocolo, la duración estándar y si requiere verificación biomédica."
			path="/catalog/asset-types"
			queryKey="asset-types"
			canWrite={canWrite}
			rowName={(r) => r.name}
			defaults={{ class: "room", requiresBiomedCheck: true, standardMinutes: 45 }}
			columns={[
				{ header: "Tipo", cell: (r) => <span className="font-semibold">{r.name}</span> },
				{ header: "Clase", cell: (r) => (r.class === "room" ? "Habitación" : "Equipo") },
				{
					header: "Plantilla",
					cell: (r) => templateById.get(r.checkpointTemplateId ?? "")?.name ?? "Sin plantilla",
				},
				{
					header: "Protocolo",
					cell: (r) => protocolById.get(r.protocolId ?? "")?.name ?? "Sin protocolo",
				},
				{
					header: "Duración",
					cell: (r) => `${r.standardMinutes} min`,
					className: "font-mono tabular-nums",
				},
				{ header: "Biomédico", cell: (r) => (r.requiresBiomedCheck ? "Sí" : "No") },
				{
					header: "Activos",
					cell: (r) => formatInteger(r.assetCount),
					className: "font-mono tabular-nums",
				},
			]}
			fields={[
				{
					name: "class",
					label: "Clase",
					kind: "select",
					options: [
						{ value: "room", label: "Habitación" },
						{ value: "equipment", label: "Equipo biomédico" },
					],
				},
				{ name: "name", label: "Nombre", kind: "text" },
				{
					name: "checkpointTemplateId",
					label: "Plantilla de puntos",
					kind: "select",
					optional: true,
					placeholder: "Sin plantilla",
					options: opts(templates.data, (t) => t.name),
				},
				{
					name: "protocolId",
					label: "Protocolo",
					kind: "select",
					optional: true,
					placeholder: "Sin protocolo",
					options: opts(protocols.data, (p) => p.name),
				},
				{ name: "standardMinutes", label: "Duración estándar", kind: "number", suffix: "min" },
				{
					name: "requiresBiomedCheck",
					label: "Requiere verificación biomédica",
					kind: "checkbox",
					hint: "Por defecto sí, también en habitaciones (ADR 0005).",
				},
			]}
		/>
	);
}

const expired = (iso: string | null) => iso !== null && Date.parse(iso) < Date.now();

export function SuppliesSection({ roles }: { roles: Role[] }) {
	const canWrite = can(roles, ["admin", "quality"]);
	return (
		<div className="flex flex-col gap-10">
			<ResourceSection<Product>
				title="Productos de limpieza y desinfección"
				noun="producto"
				path="/catalog/products"
				queryKey="products"
				canWrite={canWrite}
				rowName={(r) => r.name}
				columns={[
					{
						header: "Producto",
						cell: (r) => (
							<>
								<span className="font-semibold">{r.name}</span>
								{r.isExample && <Example />}
							</>
						),
					},
					{ header: "Principio activo", cell: (r) => r.activeIngredient },
					{ header: "Concentración", cell: (r) => r.concentration ?? "—" },
					{
						header: "Contacto",
						cell: (r) => (r.contactTimeMin == null ? "—" : `${r.contactTimeMin} min`),
						className: "font-mono tabular-nums",
					},
					{ header: "Registro sanitario", cell: (r) => r.sanitaryRegistration ?? "—" },
				]}
				fields={[
					{ name: "name", label: "Nombre", kind: "text" },
					{ name: "activeIngredient", label: "Principio activo", kind: "text" },
					{
						name: "concentration",
						label: "Concentración (opcional)",
						kind: "text",
						optional: true,
					},
					{
						name: "contactTimeMin",
						label: "Tiempo de contacto",
						kind: "number",
						suffix: "min",
						optional: true,
					},
					{
						name: "sanitaryRegistration",
						label: "Registro sanitario (opcional)",
						kind: "text",
						optional: true,
					},
				]}
			/>
			<ResourceSection<Luminometer>
				title="Luminómetros"
				noun="luminómetro"
				description="Un luminómetro con la verificación vencida no se puede usar en campo."
				path="/catalog/luminometers"
				queryKey="luminometers"
				canWrite={canWrite}
				rowName={(r) => `${r.brand} ${r.serial}`}
				columns={[
					{
						header: "Serial",
						cell: (r) => <span className="font-mono font-semibold">{r.serial}</span>,
					},
					{ header: "Marca y modelo", cell: (r) => `${r.brand} · ${r.model}` },
					{
						header: "Última verificación",
						cell: (r) => (r.lastVerifiedAt ? formatDate(r.lastVerifiedAt) : "—"),
					},
					{
						header: "Vence",
						cell: (r) =>
							r.verificationDueAt ? (
								<span
									className={expired(r.verificationDueAt) ? "font-semibold text-fail" : undefined}
								>
									{formatDate(r.verificationDueAt)}
									{expired(r.verificationDueAt) && " · vencido"}
								</span>
							) : (
								"—"
							),
					},
				]}
				fields={[
					{ name: "brand", label: "Marca", kind: "text" },
					{ name: "model", label: "Modelo", kind: "text" },
					{ name: "serial", label: "Serial", kind: "text" },
					{ name: "lastVerifiedAt", label: "Última verificación", kind: "date", optional: true },
					{
						name: "verificationDueAt",
						label: "Vencimiento de la verificación",
						kind: "date",
						optional: true,
					},
				]}
			/>
			<ResourceSection<SwabLot>
				title="Lotes de hisopos"
				noun="lote"
				description="Un lote vencido no se puede usar en campo."
				path="/catalog/swab-lots"
				queryKey="swab-lots"
				canWrite={canWrite}
				rowName={(r) => `${r.brand} ${r.lot}`}
				columns={[
					{ header: "Lote", cell: (r) => <span className="font-mono font-semibold">{r.lot}</span> },
					{ header: "Marca", cell: (r) => r.brand },
					{
						header: "Vence",
						cell: (r) => (
							<span className={expired(r.expiresAt) ? "font-semibold text-fail" : undefined}>
								{formatDate(r.expiresAt)}
								{expired(r.expiresAt) && " · vencido"}
							</span>
						),
					},
				]}
				fields={[
					{ name: "brand", label: "Marca", kind: "text" },
					{ name: "lot", label: "Lote", kind: "text" },
					{ name: "expiresAt", label: "Vencimiento", kind: "date" },
				]}
			/>
		</div>
	);
}

/** Miembros de una cuadrilla: operarios activos. */
function CrewMembers({ crew }: { crew: Crew }) {
	const candidates = useQuery({
		queryKey: ["catalog", "crew-candidates"],
		queryFn: () => api<Array<{ id: string; fullName: string }>>("/catalog/crews/candidates"),
	});
	const [selected, setSelected] = useState(
		() => new Set((crew.memberIds ?? "").split(",").filter(Boolean)),
	);
	const save = useMutation({
		mutationFn: () =>
			api<{ memberIds: string[] }>(`/catalog/crews/${crew.id}/members`, {
				method: "PUT",
				body: { userIds: [...selected] },
			}),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ["catalog", "crews"] }),
	});
	return (
		<fieldset className="flex flex-col gap-2 border-t border-rule pt-4">
			<legend className="text-sm font-semibold">Miembros de la cuadrilla</legend>
			<div className="grid gap-x-4 sm:grid-cols-2">
				{(candidates.data ?? []).map((p) => (
					<Checkbox
						key={p.id}
						label={p.fullName}
						checked={selected.has(p.id)}
						onChange={(on) => {
							const next = new Set(selected);
							if (on) next.add(p.id);
							else next.delete(p.id);
							setSelected(next);
						}}
					/>
				))}
			</div>
			{save.error instanceof ApiProblem && (
				<Message tone="fail" title={save.error.problem.title}>
					{save.error.fieldError("userIds") ?? save.error.problem.detail}
				</Message>
			)}
			{save.isSuccess && <p className="text-sm text-ok">Miembros guardados.</p>}
			<div>
				<Button
					variant="secondary"
					icon={<UsersThreeIcon size={16} />}
					onClick={() => save.mutate()}
					disabled={save.isPending}
				>
					{save.isPending ? "Guardando…" : "Guardar miembros"}
				</Button>
			</div>
		</fieldset>
	);
}

export function CrewsSection({ roles }: { roles: Role[] }) {
	const canWrite = can(roles, ["admin", "coordinator"]);
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const siteName = byId(sites.data);
	return (
		<ResourceSection<Crew>
			title="Cuadrillas y turnos"
			noun="cuadrilla"
			description="La capacidad en minutos por turno es la que usa el plan masivo para repartir la carga."
			path="/catalog/crews"
			queryKey="crews"
			canWrite={canWrite}
			rowName={(r) => r.name}
			defaults={{
				shift: "Día",
				shiftStart: "07:00",
				shiftEnd: "19:00",
				workDays: "1,2,3,4,5,6",
				capacityMinutes: 660,
			}}
			columns={[
				{ header: "Cuadrilla", cell: (r) => <span className="font-semibold">{r.name}</span> },
				{ header: "Sede", cell: (r) => siteName.get(r.siteId)?.name ?? "—" },
				{
					header: "Turno",
					cell: (r) => (
						<>
							{r.shift}{" "}
							<span className="font-mono tabular-nums">{`${r.shiftStart}–${r.shiftEnd}`}</span>
						</>
					),
				},
				{ header: "Días", cell: (r) => formatWorkDays(r.workDays) },
				{
					header: "Capacidad",
					cell: (r) => `${formatInteger(r.capacityMinutes)} min`,
					className: "font-mono tabular-nums",
				},
				{
					header: "Miembros",
					cell: (r) => formatInteger((r.memberIds ?? "").split(",").filter(Boolean).length),
					className: "font-mono tabular-nums",
				},
			]}
			fields={[
				{ name: "name", label: "Nombre", kind: "text" },
				{ name: "siteId", label: "Sede", kind: "select", options: opts(sites.data, (s) => s.name) },
				{
					name: "shift",
					label: "Nombre del turno",
					kind: "text",
					hint: "Por ejemplo, Día o Noche.",
				},
				{
					name: "capacityMinutes",
					label: "Capacidad por turno",
					kind: "number",
					suffix: "min",
					hint: "Suma de minutos de trabajo de la cuadrilla.",
				},
				{ name: "shiftStart", label: "Desde", kind: "time", hint: "Hora de 24 h." },
				{ name: "shiftEnd", label: "Hasta", kind: "time", hint: "Hora de 24 h." },
				{ name: "workDays", label: "Días de trabajo", kind: "days" },
			]}
			editExtra={(crew) => <CrewMembers crew={crew} />}
		/>
	);
}
