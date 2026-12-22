import { UsersThreeIcon } from "@phosphor-icons/react";
import { TEAM_NAME } from "../../../shared/team.ts";
import type { WorkOrderQuery } from "../../../shared/schemas/work-orders.ts";
import { Segmented } from "../../ui/Segmented.tsx";
import { Select } from "../../ui/Select.tsx";
import { type Floor, type Site, type Unit, useCatalogList } from "../catalog/api.ts";

export type PlaceFilter = Pick<
	Partial<WorkOrderQuery>,
	"siteId" | "floorId" | "unitId" | "assetClass"
>;

type ClassChoice = "all" | "room" | "equipment";

/** Todas, solo habitaciones o solo equipos: la misma elección en todas las pantallas. */
export function ClassPicker({
	value,
	onChange,
	size = "desk",
}: {
	value: PlaceFilter["assetClass"];
	onChange: (value: PlaceFilter["assetClass"]) => void;
	size?: "field" | "desk";
}) {
	return (
		<Segmented<ClassChoice>
			legend="Qué ver"
			hideLegend
			size={size}
			value={value ?? "all"}
			onChange={(v) => onChange(v === "all" ? undefined : v)}
			options={[
				{ value: "all", label: "Todas" },
				{ value: "room", label: "Habitaciones" },
				{ value: "equipment", label: "Equipos" },
			]}
		/>
	);
}

/** Sede (si hay más de una), piso y servicio, encadenados. */
export function PlaceSelects({
	value,
	onChange,
	hideFloor = false,
}: {
	hideFloor?: boolean;
	value: PlaceFilter;
	onChange: (patch: PlaceFilter) => void;
}) {
	const sites = useCatalogList<Site>("sites", "/catalog/sites");
	const floors = useCatalogList<Floor>("floors", "/catalog/floors");
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const sitesList = sites.data ?? [];
	const floorOptions = (floors.data ?? [])
		.filter((f) => !value.siteId || f.siteId === value.siteId)
		.sort((a, b) => a.level - b.level)
		.map((f) => ({ value: f.id, label: f.name }));
	const unitOptions = (units.data ?? [])
		.filter(
			(u) =>
				(!value.siteId || u.siteId === value.siteId) &&
				(!value.floorId || u.floorId === value.floorId),
		)
		.map((u) => ({ value: u.id, label: u.name }));
	return (
		<>
			{sitesList.length > 1 && (
				<Select
					label="Sede"
					placeholder="Todas"
					options={sitesList.map((s) => ({ value: s.id, label: s.name }))}
					value={value.siteId ?? ""}
					onChange={(e) =>
						onChange({
							siteId: e.target.value || undefined,
							floorId: undefined,
							unitId: undefined,
						})
					}
				/>
			)}
			{!hideFloor && (
				<Select
					label="Piso"
					placeholder="Todos"
					options={floorOptions}
					value={value.floorId ?? ""}
					onChange={(e) => onChange({ floorId: e.target.value || undefined, unitId: undefined })}
				/>
			)}
			<Select
				label="Servicio"
				placeholder="Todos"
				options={unitOptions}
				value={value.unitId ?? ""}
				onChange={(e) => onChange({ unitId: e.target.value || undefined })}
			/>
		</>
	);
}

/** El equipo es siempre el mismo (ADR 0028): se muestra, no se elige. */
export function TeamTag() {
	return (
		<span className="inline-flex items-center gap-1.5 rounded-sm border border-brand/40 bg-highlight px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-ink">
			<UsersThreeIcon aria-hidden="true" size={14} />
			{TEAM_NAME}
		</span>
	);
}
