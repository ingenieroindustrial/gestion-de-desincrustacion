import type { ReactNode } from "react";
import {
	type ExportOrder,
	exportRow,
	type UnitGroup,
	unitGroups,
} from "../../../../shared/export/schedule.ts";
import { TEAM_NAME } from "../../../../shared/team.ts";
import { cx } from "../../../ui/cx.ts";

/**
 * Vistas imprimibles de la programación (§4.8, ADR 0046). Se ven en pantalla como vista
 * previa y se imprimen en A4 horizontal; «Guardar como PDF» del navegador da el PDF.
 * Tinta sobre blanco, líneas de 1 px y tamaños legibles en papel.
 */

export type PrintView = "list" | "round";

interface ViewProps {
	orders: readonly ExportOrder[];
	title: string;
	subtitle: string;
	siteNames: ReadonlyMap<string, string>;
}

function SheetHeader({ title, subtitle }: { title: string; subtitle: string }) {
	return (
		<header className="mb-3 flex items-baseline justify-between gap-4 border-b border-ink pb-1.5">
			<h2 className="text-base font-semibold text-ink">{title}</h2>
			<p className="text-xs text-graphite">{subtitle}</p>
		</header>
	);
}

const th = "border-b border-ink px-1.5 py-1 text-left align-bottom text-[11px] font-semibold";
const td = "border-b border-rule px-1.5 py-0.5 align-top text-[11px] leading-snug";
const areas = (n: number) => `${n} ${n === 1 ? "área" : "áreas"}`;

function Head({ columns }: { columns: readonly (readonly [string, string?])[] }) {
	return (
		<thead>
			<tr>
				{columns.map(([label, className]) => (
					<th key={label} scope="col" className={cx(th, className)}>
						{label}
					</th>
				))}
			</tr>
		</thead>
	);
}

/** Todas las áreas en una lista, por servicio. */
function ListView({ orders, title, subtitle, siteNames }: ViewProps) {
	return (
		<article className="print-sheet">
			<SheetHeader title={title} subtitle={subtitle} />
			<table className="w-full border-collapse tabular-nums">
				<Head
					columns={[
						["Área"],
						["Piso"],
						["Estado"],
						["Realizada el"],
						["Última visita"],
						["Fecha límite"],
						["Tipo"],
						["Orden"],
					]}
				/>
				{unitGroups(orders).map((unit) => (
					<tbody key={`${unit.siteId}-${unit.unitName}`}>
						<tr className="break-after-avoid">
							<th
								colSpan={8}
								scope="colgroup"
								className="bg-paper-sunk px-1.5 pt-2 pb-1 text-left text-xs font-semibold print:bg-transparent"
							>
								{unit.unitName} · {areas(unit.orders.length)}
							</th>
						</tr>
						{unit.orders.map((o) => {
							const row = exportRow(o, siteNames);
							return (
								<tr key={o.id}>
									<td className={td}>
										<span className="font-mono">{row.areaCode}</span> · {row.areaName}
									</td>
									<td className={td}>{row.floor}</td>
									<td className={td}>{row.status}</td>
									<td className={cx(td, "font-mono")}>{row.doneOn}</td>
									<td className={cx(td, "font-mono")}>{row.lastVisit}</td>
									<td className={cx(td, "font-mono")}>{row.due}</td>
									<td className={td}>{row.kind}</td>
									<td className={cx(td, "whitespace-nowrap font-mono")}>{row.code}</td>
								</tr>
							);
						})}
					</tbody>
				))}
			</table>
		</article>
	);
}

/**
 * Hoja de recorrido: una por servicio, con columnas en blanco para anotar a mano el día en que se
 * hace cada área. No reemplaza el registro en la app.
 */
function RoundSheetView({
	unit,
	subtitle,
	siteNames,
}: Pick<ViewProps, "subtitle" | "siteNames"> & { unit: UnitGroup<ExportOrder> }) {
	return (
		<article className="print-sheet">
			<SheetHeader
				title={`Recorrido · ${unit.unitName}`}
				subtitle={`${siteNames.get(unit.siteId) ?? ""} · ${subtitle}`}
			/>
			<p className="mb-2 text-[11px] text-graphite">
				Equipo: {TEAM_NAME} · {areas(unit.orders.length)}
			</p>
			<table className="w-full border-collapse tabular-nums">
				<Head
					columns={[
						["#", "w-6"],
						["Área"],
						["Última visita"],
						["Fecha", "w-24"],
						["Inicio", "w-16"],
						["Fin", "w-16"],
						["Observaciones", "w-1/3"],
					]}
				/>
				<tbody>
					{unit.orders.map((o, i) => {
						const row = exportRow(o, siteNames);
						return (
							<tr key={o.id} className="h-8 break-inside-avoid">
								<td className={cx(td, "font-mono")}>{i + 1}</td>
								<td className={td}>
									<span className="font-mono">{row.areaCode}</span> · {row.areaName}
									{row.notes && <span className="block text-graphite">{row.notes}</span>}
								</td>
								<td className={cx(td, "font-mono")}>{row.lastVisit}</td>
								<td className={cx(td, "border-l font-mono")}>{row.doneOn}</td>
								<td className={cx(td, "border-l")} />
								<td className={cx(td, "border-l")} />
								<td className={cx(td, "border-l")} />
							</tr>
						);
					})}
				</tbody>
			</table>
		</article>
	);
}

export function PrintViewOf({ view, ...props }: ViewProps & { view: PrintView }): ReactNode {
	if (view === "list") return <ListView {...props} />;
	return unitGroups(props.orders.filter((o) => o.status !== "cancelled")).map((unit) => (
		<RoundSheetView key={`${unit.siteId}-${unit.unitName}`} unit={unit} {...props} />
	));
}
