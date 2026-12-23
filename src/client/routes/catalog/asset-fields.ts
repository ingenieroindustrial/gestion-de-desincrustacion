import { useQuery } from "@tanstack/react-query";
import {
	ASSET_STATUS_LABELS,
	ROOM_KIND_LABELS,
	ROOM_KIND_VALUES,
} from "../../../shared/schemas/catalog-input.ts";
import { api } from "../../lib/api.ts";
import { type Asset, type AssetType, byId, type Unit, useCatalogList } from "./api.ts";
import type { FieldDef } from "./ResourceSection.tsx";

/** Campos de una habitación o un equipo, iguales en Catálogo y en los inventarios. */
export function useAssetFields(assetClass: "room" | "equipment", siteId?: string): FieldDef[] {
	const units = useCatalogList<Unit>("units", "/catalog/units");
	const types = useCatalogList<AssetType>("asset-types", "/catalog/asset-types");
	const rooms = useQuery({
		queryKey: ["catalog", "assets", "class=room"],
		queryFn: () => api<Asset[]>("/catalog/assets?class=room"),
	});
	const unitById = byId(units.data);
	const inSite = <T extends { siteId: string }>(rows: T[] | undefined) =>
		(rows ?? []).filter((r) => !siteId || r.siteId === siteId);
	const unitOptions = inSite(units.data).map((u) => ({ value: u.id, label: u.name }));
	const isRoom = assetClass === "room";
	return [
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
			options: inSite(rooms.data).map((r) => ({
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
			hint: "Un equipo «No apto» en la verificación biomédica pasa automáticamente a Fuera de servicio.",
		},
	];
}
