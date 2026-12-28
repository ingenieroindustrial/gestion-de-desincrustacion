import { useQuery } from "@tanstack/react-query";
import {
	ASSET_STATUS_LABELS,
	ROOM_KIND_LABELS,
	ROOM_KIND_VALUES,
} from "../../../shared/schemas/catalog-input.ts";
import { api } from "../../lib/api.ts";
import {
	type Asset,
	type AssetType,
	byId,
	type EquipmentGroup,
	type Unit,
	useCatalogList,
} from "./api.ts";
import type { FieldDef, FormValues } from "./ResourceSection.tsx";

type AssetClass = AssetType["class"];

/**
 * Campos de un área, iguales en Catálogo y en el inventario (ADR 0046). La clase sale del tipo que
 * se elige: un espacio pide camas; un equipo biomédico, serial y marca.
 */
export function useAssetFields(siteId?: string): {
	/** Al editar, el tipo solo cambia dentro de su clase. */
	fields: (editing: { class: AssetClass } | null) => FieldDef[];
	/** Clase del tipo elegido: viaja al crear y no se muestra. */
	fixed: (values: FormValues) => { class: AssetClass };
} {
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const types = useCatalogList<AssetType>("asset-types", "/catalog/asset-types");
	const groups = useCatalogList<EquipmentGroup>("equipment-groups", "/catalog/equipment-groups");
	const rooms = useQuery({
		queryKey: ["catalog", "assets", "class=room"],
		queryFn: () => api<Asset[]>("/catalog/assets?class=room"),
	});
	const unitById = byId(units.data);
	const inSite = <T extends { siteId: string }>(rows: T[] | undefined) =>
		(rows ?? []).filter((r) => !siteId || r.siteId === siteId);
	const unitOptions = inSite(units.data).map((u) => ({ value: u.id, label: u.name }));
	const typeById = byId(types.data);
	const classOf = (v: FormValues) => typeById.get(String(v.assetTypeId ?? ""))?.class;
	const isRoom = (v: FormValues) => classOf(v) === "room";
	const isEquipment = (v: FormValues) => classOf(v) === "equipment";
	const fields = (editing: { class: AssetClass } | null): FieldDef[] => [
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
			label: "Tipo de área",
			kind: "select",
			options: (types.data ?? [])
				.filter((t) => !editing || t.class === editing.class)
				.map((t) => ({ value: t.id, label: t.name })),
		},
		{
			name: "equipmentGroupId",
			label: "Equipos del área",
			kind: "select",
			optional: true,
			placeholder: "Sin equipos asociados",
			hint: "Los que aparecen en la ronda para revisar y medir.",
			options: (groups.data ?? []).map((g) => ({
				value: g.id,
				label: `${g.name} (${g.equipment.length})`,
			})),
		},
		{
			name: "roomKind",
			label: "Uso del espacio",
			kind: "select",
			optional: true,
			options: ROOM_KIND_VALUES.map((v) => ({ value: v, label: ROOM_KIND_LABELS[v] })),
			visible: isRoom,
		},
		{
			name: "bedCount",
			label: "Camas",
			kind: "number",
			optional: true,
			visible: isRoom,
		},
		{
			name: "roomId",
			label: "Dentro de",
			kind: "select",
			optional: true,
			placeholder: "No está dentro de otra área",
			hint: "Si está dentro de otra área, se revisa con ella y no se programa aparte.",
			options: inSite(rooms.data).map((r) => ({
				value: r.id,
				label: `${r.code} · ${unitById.get(r.unitId)?.name ?? ""}`,
			})),
			visible: isEquipment,
		},
		{ name: "serial", label: "Serial", kind: "text", optional: true, visible: isEquipment },
		{
			name: "fixedAssetNumber",
			label: "N.º de activo fijo",
			kind: "text",
			optional: true,
			visible: isEquipment,
		},
		{ name: "brand", label: "Marca", kind: "text", optional: true, visible: isEquipment },
		{ name: "model", label: "Modelo", kind: "text", optional: true, visible: isEquipment },
		{
			name: "criticality",
			label: "Criticidad",
			kind: "text",
			optional: true,
			visible: isEquipment,
		},
		{
			name: "status",
			label: "Estado",
			kind: "select",
			options: (["active", "out_of_service", "retired"] as const).map((v) => ({
				value: v,
				label: ASSET_STATUS_LABELS[v],
			})),
			hint: "Un equipo «No apto» en la verificación biomédica pasa automáticamente a Fuera de servicio.",
		},
	];
	return { fields, fixed: (v) => ({ class: classOf(v) ?? "room" }) };
}
