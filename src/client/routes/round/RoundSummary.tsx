import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import {
	equipmentStateLabel,
	readingMeets,
	type RoundContent,
} from "../../../shared/round/schemas.ts";
import { MeetsTag } from "../../ui/StatusTag.tsx";
import type { RoundOrder } from "./api.ts";

/** La ronda en una columna, para leerla completa en el teléfono antes de firmar. */
export function RoundSummary({ order, round }: { order: RoundOrder; round: RoundContent }) {
	return (
		<div className="flex flex-col gap-4 text-sm">
			<dl className="grid grid-cols-2 gap-x-4 gap-y-2">
				{[
					["Fecha", formatIsoDay(round.roundDate)],
					["Horario", `${round.startTime ?? "—"} a ${round.endTime ?? "—"}`],
					["Servicio", order.unitName],
					["Ubicación", round.specificLocation],
				].map(([label, value]) => (
					<div key={label}>
						<dt className="text-xs text-graphite">{label}</dt>
						<dd className="font-semibold">{value}</dd>
					</div>
				))}
			</dl>
			<section>
				<h4 className="eyebrow mb-1">Equipos revisados ({round.equipment.length})</h4>
				<ul className="divide-y divide-rule border-y border-rule">
					{round.equipment.map((e, i) => (
						<li key={i} className="py-2">
							<span className="flex flex-wrap justify-between gap-x-3">
								<span className="font-semibold">{e.name}</span>
								<span className="font-mono text-xs">{e.serial}</span>
							</span>
							<span className="text-graphite">
								Físico: {equipmentStateLabel(e.physicalState)} · Funcional:{" "}
								{equipmentStateLabel(e.functionalState)}
								{e.reportNumber && ` · Reporta ${e.reportNumber}`}
							</span>
							{e.notes && <span className="block">{e.notes}</span>}
						</li>
					))}
					{round.equipment.length === 0 && (
						<li className="py-2 text-graphite">Ninguno registrado.</li>
					)}
				</ul>
			</section>
			<section>
				<h4 className="eyebrow mb-1">Luminometría ({round.readings.length})</h4>
				<ul className="divide-y divide-rule border-y border-rule">
					{round.readings.map((r, i) => (
						<li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
							<span>
								<span className="font-semibold">{r.surface}</span>
								<span className="block font-mono text-xs">
									{formatInteger(r.rlu)}
									{r.retestRlu !== null && ` → ${formatInteger(r.retestRlu)}`} RLU
								</span>
								{r.notes && <span className="block">{r.notes}</span>}
							</span>
							<MeetsTag meets={readingMeets(r)} />
						</li>
					))}
					{round.readings.length === 0 && <li className="py-2 text-graphite">Sin mediciones.</li>}
				</ul>
			</section>
			<p>
				<span className="text-graphite">Equipos con batería conectados: </span>
				<span className="font-semibold">
					{round.batteryConnected === null ? "—" : round.batteryConnected ? "Sí" : "No"}
				</span>
				{round.batteryReason && ` (${round.batteryReason})`}
			</p>
			{round.otherNotes && (
				<p>
					<span className="text-graphite">Otras observaciones: </span>
					{round.otherNotes}
				</p>
			)}
		</div>
	);
}
