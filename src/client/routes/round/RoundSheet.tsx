import { Fragment, type ReactNode } from "react";
import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { dailyRole, dailySummary } from "../../../shared/round/daily.ts";
import {
	equipmentStateLabel,
	readingMeets,
	readingValues,
	type RoundReading,
	SIGNATURE_ROLE_LABELS,
	SIGNATURE_ROLES,
} from "../../../shared/round/schemas.ts";
import { ROUND_FORMAT } from "../../../shared/round/format.ts";
import logoUrl from "../../assets/logo-formato.png";
import supersaludUrl from "../../assets/vigilado-supersalud.png";
import { type RoundOrder, signatureSrc, type StoredRound } from "./api.ts";

/** Filas mínimas de cada tabla, como en el formato en papel. */
const MIN_EQUIPMENT = 12;
const MIN_READINGS = 6;

const meetsText = (meets: boolean) => (meets ? "✓ Cumple" : "✕ No cumple");

/** Si se midió de nuevo se ven todos los valores: los que fallaron y el que quedó. */
const values = (r: RoundReading) => `${readingValues(r).map(formatInteger).join(" → ")} RLU`;

function Pair({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="sheet-pair">
			<span className="sheet-label">{label}</span>
			<span className="sheet-value">{children}</span>
		</div>
	);
}

/** Encabezado institucional: logo, nombre del formato, control documental y responsables. */
function FormatHead() {
	const f = ROUND_FORMAT;
	const [made, reviewed, approved] = f.responsibles;
	const [first, second, third] = f.dates;
	return (
		<table className="sheet-format">
			<colgroup>
				{[10.8, 13, 12.7, 25.3, 12.6, 12.8, 12.8].map((w, i) => (
					<col key={i} style={{ width: `${w}%` }} />
				))}
			</colgroup>
			<tbody>
				<tr>
					<td rowSpan={6} colSpan={2} className="sheet-logo">
						<img src={logoUrl} alt="Medical" />
					</td>
					<td rowSpan={2} colSpan={3} className="sheet-name">
						{f.kind}
					</td>
					<td colSpan={2}>{f.code}</td>
				</tr>
				<tr>
					<td colSpan={2}>{f.version}</td>
				</tr>
				<tr>
					<td rowSpan={2} colSpan={3} className="sheet-name">
						{f.process}
					</td>
					<td>{first[0]}</td>
					<td>{first[1]}</td>
				</tr>
				<tr>
					<td>{second[0]}</td>
					<td>{second[1]}</td>
				</tr>
				<tr>
					<td rowSpan={2} colSpan={3} className="sheet-name">
						<h2>{f.title}</h2>
					</td>
					<td>{third[0]}</td>
					<td>{third[1]}</td>
				</tr>
				<tr>
					<td>{f.pages}</td>
					<td>{f.status}</td>
				</tr>
				<tr className="sheet-responsibles">
					<th scope="row">{made[0]}</th>
					<td>{made[1]}</td>
					<th scope="row">{reviewed[0]}</th>
					<td>{reviewed[1]}</td>
					<th scope="row">{approved[0]}</th>
					<td colSpan={2}>{approved[1]}</td>
				</tr>
			</tbody>
		</table>
	);
}

/** Filas libres anuladas con una diagonal, igual que se hace a mano. */
function Blank({ rows, columns }: { rows: number; columns: number }) {
	if (rows <= 0) return null;
	return (
		<tr aria-hidden="true">
			<td colSpan={columns} className="sheet-blank" style={{ height: `${rows * 1.7}em` }}>
				<svg viewBox="0 0 100 100" preserveAspectRatio="none">
					<line x1="0" y1="0" x2="100" y2="100" vectorEffect="non-scaling-stroke" />
				</svg>
			</td>
		</tr>
	);
}

/** Con varias visitas en la hoja, cada bloque empieza por el área. */
function VisitHead({
	visit,
	columns,
	empty,
}: {
	visit: SheetVisit;
	columns: number;
	empty: string | null;
}) {
	const { order, round } = visit;
	return (
		<tr className="sheet-visit">
			<th colSpan={columns} scope="rowgroup">
				<span className="sheet-code">{order.assetCode}</span> · {order.assetName}
				{round?.startTime && ` · ${round.startTime} a ${round.endTime ?? "—"}`}
				{empty && <em> · {empty}</em>}
			</th>
		</tr>
	);
}

export interface SheetVisit {
	order: RoundOrder;
	visitDate: string;
	round: StoredRound | null;
}

/**
 * La hoja del día de un servicio, con la cuadrícula y el encabezado de control documental del
 * formato en papel (ADR 0029, 0031 y 0047). Reúne todas las visitas de ese día en el servicio. Se ve
 * igual en pantalla, impresa o en PDF.
 */
export function RoundSheet({ visits }: { visits: readonly SheetVisit[] }) {
	const [first] = visits;
	if (!first) return null;
	const { order } = first;
	const many = visits.length > 1;
	const day = dailySummary(visits);
	const equipmentRows = visits.reduce(
		(n, v) => n + (v.round?.equipment.length ?? 0) + Number(many),
		0,
	);
	const readingRows = visits.reduce(
		(n, v) => n + (v.round?.readings.length ?? 0) + Number(many),
		0,
	);
	return (
		<article
			className="round-sheet"
			aria-label={`Ronda de ${order.unitName}, ${formatIsoDay(first.visitDate)}`}
		>
			<FormatHead />
			<div className="sheet-head">
				<Pair label="Fecha">{formatIsoDay(first.visitDate)}</Pair>
				<Pair label="Hora de inicio">{day.startTime ?? ""}</Pair>
				<Pair label="Servicio">
					{/* Con una sola visita, aquí se dice de qué área es; con varias, en cada bloque. */}
					{many ? order.unitName : `${order.unitName} · ${order.assetName}`}
				</Pair>
				<Pair label="Ubicación específica">{day.locations.join(" · ")}</Pair>
			</div>

			<table>
				<colgroup>
					<col style={{ width: "24%" }} />
					<col style={{ width: "13%" }} />
					<col style={{ width: "12%" }} />
					<col style={{ width: "13%" }} />
					<col style={{ width: "12%" }} />
					<col />
				</colgroup>
				<thead>
					<tr>
						{[
							"Equipos revisados",
							"SN / Activo",
							"Estado físico",
							"Estado funcional",
							"# Reporta",
							"Observaciones",
						].map((h) => (
							<th key={h} scope="col">
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{visits.map((v) => (
						<Fragment key={v.order.id}>
							{many && (
								<VisitHead
									visit={v}
									columns={6}
									empty={
										v.round === null
											? "Sin registrar"
											: v.round.equipment.length === 0
												? "Sin equipos"
												: null
									}
								/>
							)}
							{v.round?.equipment.map((e, i) => (
								<tr key={i}>
									<td>{e.name}</td>
									<td className="sheet-code">{e.serial}</td>
									<td className="sheet-center">{equipmentStateLabel(e.physicalState)}</td>
									<td className="sheet-center">{equipmentStateLabel(e.functionalState)}</td>
									<td className="sheet-center">{e.reportNumber ?? "—"}</td>
									<td>{e.notes ?? "—"}</td>
								</tr>
							))}
						</Fragment>
					))}
					<Blank rows={MIN_EQUIPMENT - equipmentRows} columns={6} />
				</tbody>
			</table>

			<table>
				<thead>
					<tr>
						<th scope="col">Otras observaciones</th>
					</tr>
				</thead>
				<tbody>
					{day.otherNotes ? (
						<tr>
							<td className="sheet-notes">{day.otherNotes}</td>
						</tr>
					) : (
						<Blank rows={2} columns={1} />
					)}
				</tbody>
			</table>

			<table>
				<colgroup>
					<col style={{ width: "36%" }} />
					<col style={{ width: "18%" }} />
					<col style={{ width: "16%" }} />
					<col />
				</colgroup>
				<thead>
					<tr>
						<th colSpan={4} scope="colgroup">
							Medición luminometría
						</th>
					</tr>
					<tr>
						{["Superficie", "Valor medido", "Cumple / No cumple", "Observaciones"].map((h) => (
							<th key={h} scope="col">
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{visits.map((v) => (
						<Fragment key={v.order.id}>
							{many && (
								<VisitHead
									visit={v}
									columns={4}
									empty={v.round?.readings.length ? null : "Sin luminometría"}
								/>
							)}
							{v.round?.readings.map((r, i) => (
								<tr key={i}>
									<td>{r.surface}</td>
									<td className="sheet-center sheet-code">{values(r)}</td>
									<td className="sheet-center">{meetsText(readingMeets(r))}</td>
									<td>{r.notes ?? "—"}</td>
								</tr>
							))}
						</Fragment>
					))}
					<Blank rows={MIN_READINGS - readingRows} columns={4} />
				</tbody>
			</table>

			<table className="sheet-battery">
				<colgroup>
					<col style={{ width: "34%" }} />
					<col style={{ width: "11%" }} />
					<col style={{ width: "11%" }} />
					<col />
				</colgroup>
				<tbody>
					<tr>
						<th rowSpan={2} scope="row">
							Todos los equipos que cuentan con batería quedan conectados a la red eléctrica
						</th>
						<th scope="col">Sí</th>
						<th scope="col">No</th>
						<th scope="col">Si la respuesta fue no, ¿por qué motivo?</th>
					</tr>
					<tr>
						<td className="sheet-center">
							{day.batteryConnected === true && <span aria-label="Marcado">✓</span>}
						</td>
						<td className="sheet-center">
							{day.batteryConnected === false && <span aria-label="Marcado">✓</span>}
						</td>
						<td className="sheet-notes">{day.batteryReason ?? "—"}</td>
					</tr>
				</tbody>
			</table>

			<div className="sheet-end">
				<Pair label="Hora final">{day.endTime ?? ""}</Pair>
			</div>

			<div className="sheet-signatures">
				{SIGNATURE_ROLES.map((role) => {
					const { signatures, unsigned } = dailyRole(visits, role);
					return (
						<section key={role}>
							<h3>{SIGNATURE_ROLE_LABELS[role]}:</h3>
							<p>
								<span className="sheet-label">Nombre:</span>{" "}
								{signatures.map((s) => s.fullName).join(", ")}
								{signatures.length > 0 && (
									<small>
										{[...new Set(signatures.flatMap((s) => s.jobTitle ?? []))].join(", ")}
										{unsigned.length > 0 &&
											` (falta en ${unsigned.map((v) => v.order.assetCode).join(", ")})`}
									</small>
								)}
							</p>
							<div>
								<span className="sheet-label">Firma:</span>
								<span className="sheet-strokes">
									{signatures.map((s) => (
										<img
											key={s.signatureSvg}
											src={signatureSrc(s.signatureSvg)}
											alt={`Firma de ${s.fullName}`}
										/>
									))}
								</span>
							</div>
						</section>
					);
				})}
			</div>
			<footer>
				<img src={supersaludUrl} alt="Vigilado Supersalud" />
				<p>{ROUND_FORMAT.privacy}</p>
				<strong>{ROUND_FORMAT.copy}</strong>
			</footer>
		</article>
	);
}
