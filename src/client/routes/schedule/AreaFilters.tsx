import { Field } from "../../ui/Field.tsx";
import { Select } from "../../ui/Select.tsx";
import type { Area } from "./api.ts";

export interface AreaPlace {
	floorId?: string | undefined;
	unitId?: string | undefined;
	q?: string | undefined;
}
type Placed = Pick<Area, "code" | "name" | "unitId" | "unitName" | "floorId" | "floorName">;

export function inPlace(area: Placed, { floorId, unitId, q }: AreaPlace): boolean {
	const needle = q?.trim().toLowerCase();
	return (
		(!floorId || area.floorId === floorId) &&
		(!unitId || area.unitId === unitId) &&
		(!needle || `${area.code} ${area.name}`.toLowerCase().includes(needle))
	);
}

/** Piso, servicio y búsqueda sobre las áreas que ya están en pantalla. */
export function AreaFilters({
	areas,
	value,
	onChange,
}: {
	areas: readonly Placed[];
	value: AreaPlace;
	onChange: (value: AreaPlace) => void;
}) {
	const options = (rows: ReadonlyArray<readonly [string, string]>) =>
		[...new Map(rows)]
			.sort((a, b) => a[1].localeCompare(b[1], "es", { numeric: true }))
			.map(([v, label]) => ({ value: v, label }));
	const onFloor = areas.filter((a) => !value.floorId || a.floorId === value.floorId);
	return (
		<div className="controls flex flex-wrap items-end gap-3">
			<Select
				label="Piso"
				placeholder="Todos"
				className="lg:min-w-40"
				options={options(areas.map((a) => [a.floorId, a.floorName]))}
				value={value.floorId ?? ""}
				onChange={(e) =>
					onChange({ ...value, floorId: e.target.value || undefined, unitId: undefined })
				}
			/>
			<Select
				label="Servicio"
				placeholder="Todos"
				className="lg:min-w-52"
				options={options(onFloor.map((a) => [a.unitId, a.unitName]))}
				value={value.unitId ?? ""}
				onChange={(e) => onChange({ ...value, unitId: e.target.value || undefined })}
			/>
			<Field
				label="Buscar"
				type="search"
				placeholder="Código o nombre"
				className="wide lg:min-w-60"
				value={value.q ?? ""}
				onChange={(e) => onChange({ ...value, q: e.target.value || undefined })}
			/>
		</div>
	);
}
