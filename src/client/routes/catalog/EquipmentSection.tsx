import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Role } from "../../../shared/auth/roles.ts";
import { normalizeText } from "../../../shared/catalog-import.ts";
import {
	type EquipmentGroupInput,
	parseEquipmentSheet,
} from "../../../shared/round/area-equipment.ts";
import { ApiProblem, api } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { FileButton, XLSX_ACCEPT } from "../../ui/FileButton.tsx";
import { Message } from "../../ui/Message.tsx";
import type { EquipmentGroup } from "./api.ts";
import { readRows } from "./import/excel.ts";
import { ResourceSection } from "./ResourceSection.tsx";

interface ImportResult {
	created: number;
	updated: number;
	assigned: number;
	pending: { id: string; code: string; name: string; unitName: string }[];
}

type Stage =
	| { kind: "idle" }
	| { kind: "working"; label: string }
	| { kind: "review"; groups: EquipmentGroupInput[] }
	| { kind: "done"; result: ImportResult }
	| { kind: "failed"; title: string; detail: string };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Equipos por área (ADR 0048): qué se revisa y se mide en cada tipo de área. */
export function EquipmentSection({ roles }: { roles: Role[] }) {
	const canWrite = roles.includes("admin");
	const client = useQueryClient();
	const [stage, setStage] = useState<Stage>({ kind: "idle" });

	async function read(file: File) {
		setStage({ kind: "working", label: "Leyendo el archivo…" });
		try {
			const rows = await readRows(file, "Áreas");
			const hasHeader = rows.some((r) => r.some((c) => normalizeText(c).startsWith("equipo")));
			const groups = hasHeader ? parseEquipmentSheet(rows) : [];
			setStage(
				groups.length > 0
					? { kind: "review", groups }
					: {
							kind: "failed",
							title: "El archivo no trae equipos por área",
							detail: "Usa una hoja «Áreas» con las columnas Área y Equipo, un equipo por fila.",
						},
			);
		} catch {
			setStage({
				kind: "failed",
				title: "No se pudo leer el archivo",
				detail: "Guárdalo como Excel (.xlsx) e intenta de nuevo.",
			});
		}
	}

	async function save(groups: EquipmentGroupInput[]) {
		setStage({ kind: "working", label: "Importando…" });
		try {
			const result = await api<ImportResult>("/catalog/equipment-groups/import", {
				method: "POST",
				body: { groups },
			});
			await client.invalidateQueries({ queryKey: ["catalog"] });
			await client.invalidateQueries({ queryKey: ["rounds"] });
			setStage({ kind: "done", result });
		} catch (error) {
			const problem = error instanceof ApiProblem ? error.problem : null;
			setStage({
				kind: "failed",
				title: problem?.title ?? "No se pudo importar",
				detail: problem?.detail ?? "Intenta de nuevo.",
			});
		}
	}

	return (
		<div className="flex flex-col gap-6">
			<div aria-live="polite" className="flex flex-col gap-4 empty:hidden">
				{stage.kind === "working" && <p className="font-semibold">{stage.label}</p>}
				{stage.kind === "failed" && (
					<Message tone="fail" title={stage.title}>
						{stage.detail}
					</Message>
				)}
				{stage.kind === "review" && (
					<div className="surface flex flex-col gap-4 rounded-md p-5">
						<div>
							<h3 className="font-semibold">Revisa antes de importar</h3>
							<p className="max-w-prose text-sm text-graphite">
								Un grupo que ya existe toma la lista del archivo. Las áreas sin grupo se asocian por
								su nombre; las que ya tienen uno solo cambian si el archivo trae un grupo que se
								llama igual.
							</p>
						</div>
						<ul className="columns-1 gap-8 text-sm sm:columns-2 lg:columns-3">
							{stage.groups.map((g) => (
								<li key={g.name} className="flex justify-between gap-3 border-b border-rule py-1.5">
									<span>{g.name}</span>
									<span className="font-mono tabular-nums">{g.equipment.length}</span>
								</li>
							))}
						</ul>
						<div className="controls flex gap-3">
							<Button onClick={() => void save(stage.groups)}>
								{`Importar ${count(stage.groups.length, "grupo", "grupos")}`}
							</Button>
							<Button variant="quiet" onClick={() => setStage({ kind: "idle" })}>
								Cancelar
							</Button>
						</div>
					</div>
				)}
				{stage.kind === "done" && (
					<>
						<Message tone="ok" title="Equipos importados">
							{count(stage.result.created, "grupo nuevo", "grupos nuevos")},{" "}
							{count(stage.result.updated, "actualizado", "actualizados")} y{" "}
							{count(stage.result.assigned, "área asociada", "áreas asociadas")}.
						</Message>
						{stage.result.pending.length > 0 && (
							<Message
								tone="caution"
								title={`${count(stage.result.pending.length, "área quedó", "áreas quedaron")} sin equipos asociados`}
							>
								<p>
									Su nombre no coincide con ningún grupo. Asígnalo en Catálogo › Áreas, en el campo
									«Equipos del área».
								</p>
								<ul className="mt-2 list-disc pl-5">
									{stage.result.pending.map((a) => (
										<li key={a.id}>
											<span className="font-mono">{a.code}</span> {a.name} · {a.unitName}
										</li>
									))}
								</ul>
							</Message>
						)}
					</>
				)}
			</div>
			<ResourceSection<EquipmentGroup>
				title="Equipos por área"
				noun="grupo"
				description="Los equipos que se revisan y se miden en cada tipo de área. En la ronda aparecen solos y se puede agregar otra unidad de cualquiera."
				path="/catalog/equipment-groups"
				queryKey="equipment-groups"
				canWrite={canWrite}
				rowName={(r) => r.name}
				toolbar={
					canWrite && (
						<FileButton
							variant="secondary"
							accept={XLSX_ACCEPT}
							disabled={stage.kind === "working"}
							onFile={(file) => void read(file)}
						>
							Importar de Excel
						</FileButton>
					)
				}
				columns={[
					{ header: "Grupo", cell: (r) => <span className="font-semibold">{r.name}</span> },
					{
						header: "Equipos",
						cell: (r) => (
							<details>
								<summary className="min-h-11 cursor-pointer content-center lg:min-h-9">
									{count(r.equipment.length, "equipo", "equipos")}
								</summary>
								<ul className="list-disc pb-2 pl-5 text-left">
									{r.equipment.map((e) => (
										<li key={e}>{e}</li>
									))}
								</ul>
							</details>
						),
					},
					{ header: "Áreas", cell: (r) => r.areaCount, className: "font-mono tabular-nums" },
				]}
				fields={[
					{ name: "name", label: "Nombre del grupo", kind: "text", hint: "Por ejemplo, UCI." },
					{
						name: "equipment",
						label: "Equipos",
						kind: "lines",
						rows: 12,
						hint: "Uno por línea, en el orden en que salen en la ronda.",
					},
				]}
			/>
		</div>
	);
}
