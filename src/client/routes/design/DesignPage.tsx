import {
	ArrowRightIcon,
	CameraIcon,
	FloppyDiskIcon,
	MoonIcon,
	QrCodeIcon,
	SunIcon,
	TrashIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import { formatDateTime, formatInteger } from "../../../shared/format.ts";
import { WORK_ORDER_STATUSES, type WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { AppBar } from "../../ui/AppBar.tsx";
import { Button } from "../../ui/Button.tsx";
import { Field } from "../../ui/Field.tsx";
import { Indicator } from "../../ui/Indicator.tsx";
import { EmptyState, Message } from "../../ui/Message.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { CountUp, DrawnCheck, ProgressRing, SkeletonList } from "../../ui/motion.tsx";
import { RoundBadge } from "../../ui/RoundBadge.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { MeetsTag } from "../../ui/StatusTag.tsx";

const SECTIONS = [
	["principios", "Principios"],
	["color", "Color"],
	["tipografia", "Tipografía"],
	["reticula", "Retícula y forma"],
	["acciones", "Acciones"],
	["campos", "Campos"],
	["estados", "Estados"],
	["movimiento", "Movimiento"],
	["indicadores", "Indicadores"],
	["tablas", "Tablas"],
	["mensajes", "Mensajes"],
] as const;

const COLORS: Array<{ token: string; day: string; night: string; use: string; contrast?: string }> =
	[
		{ token: "paper", day: "#FAFBFD", night: "#0B1626", use: "Fondo general" },
		{
			token: "paper-sunk",
			day: "#EDF1F6",
			night: "#13223A",
			use: "Zonas hundidas, filas alternas",
		},
		{ token: "ink", day: "#0F2340", night: "#E6EDF7", use: "Texto principal", contrast: "15,2:1" },
		{
			token: "graphite",
			day: "#4D5A6C",
			night: "#A3B3C9",
			use: "Texto secundario",
			contrast: "6,8:1",
		},
		{ token: "rule", day: "#D3DBE6", night: "#2A3E5C", use: "Líneas de 1 px (no informativas)" },
		{
			token: "control",
			day: "#6B7A8F",
			night: "#7D91AD",
			use: "Borde de campos y controles",
			contrast: "4,3:1",
		},
		{
			token: "brand",
			day: "#21529C",
			night: "#8DB8F2",
			use: "Logo, filete, acción principal, enlaces",
			contrast: "7,4:1",
		},
		{
			token: "highlight",
			day: "#CFE3FA",
			night: "#24487A",
			use: "Solo relleno tras tinta: selección, foco, activo",
		},
		{ token: "ok", day: "#17714A", night: "#5BCB94", use: "Conforme", contrast: "5,8:1" },
		{ token: "caution", day: "#8A5700", night: "#E9B45A", use: "Precaución", contrast: "5,9:1" },
		{ token: "fail", day: "#C23A1A", night: "#FF8A70", use: "No conforme", contrast: "5,2:1" },
	];

const TYPE_SCALE: Array<{ token: string; size: string; sample: string; mono?: boolean }> = [
	{ token: "display", size: "72/72", sample: "1.250", mono: true },
	{ token: "3xl", size: "36/44", sample: "Dashboard" },
	{ token: "2xl", size: "28/36", sample: "UCI Adultos · Piso 2" },
	{ token: "xl", size: "22/28", sample: "Registrar lectura" },
	{ token: "lg", size: "18/28", sample: "Cubículo UCI 204 · Ventilador mecánico" },
	{
		token: "base",
		size: "16/24",
		sample: "La superficie se desincrustó y se dejó secar antes del hisopado.",
	},
	{ token: "sm", size: "14/20", sample: "Programada para el 16/12/2026 a las 14:00" },
	{ token: "xs", size: "13/20", sample: "Lote de hisopos UXL-24B207 · vence 13/08/2027" },
	{ token: "2xs", size: "12/16", sample: "PUNTO DE CONTROL" },
];

const ORDERS: Array<{
	code: string;
	asset: string;
	unit: string;
	status: WorkOrderStatus;
	rlu: number | null;
	at: string;
}> = [
	{
		code: "DES-2026-005812",
		asset: "Cubículo UCI 204",
		unit: "UCI Adultos",
		status: "closed",
		rlu: 118,
		at: "2026-12-16T13:42:00Z",
	},
	{
		code: "DES-2026-005813",
		asset: "Ventilador mecánico VM-07",
		unit: "UCI Adultos",
		status: "scheduled",
		rlu: null,
		at: "2026-12-16T14:05:00Z",
	},
	{
		code: "DES-2026-005814",
		asset: "Habitación compartida 312",
		unit: "Hospitalización 3.er piso",
		status: "scheduled",
		rlu: 1840,
		at: "2026-12-16T14:20:00Z",
	},
	{
		code: "DES-2026-005815",
		asset: "Bomba de infusión BI-23",
		unit: "Oncología",
		status: "done",
		rlu: 96,
		at: "2026-12-16T15:02:00Z",
	},
	{
		code: "DES-2026-005816",
		asset: "Cubículo de urgencias 09",
		unit: "Urgencias",
		status: "scheduled",
		rlu: null,
		at: "2026-12-16T15:30:00Z",
	},
];

function Section({
	id,
	title,
	intro,
	children,
}: {
	id: string;
	title: string;
	intro?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section
			id={id}
			aria-labelledby={`${id}-titulo`}
			className="scroll-mt-6 border-t border-ink pt-6"
		>
			<div className="mb-6 grid gap-2 md:grid-cols-[14rem_1fr] md:gap-8">
				<h2 id={`${id}-titulo`} className="text-xl font-semibold">
					{title}
				</h2>
				{intro && <p className="max-w-prose text-sm text-graphite">{intro}</p>}
			</div>
			{children}
		</section>
	);
}

function Specimen({
	label,
	children,
	className,
}: {
	label: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div className={className}>
			<p className="eyebrow mb-3">{label}</p>
			{children}
		</div>
	);
}

export function DesignPage() {
	const [theme, setTheme] = useState<"day" | "night">("day");
	const [rluText, setRluText] = useState("118");
	const [segment, setSegment] = useState<"room" | "equipment">("room");

	useEffect(() => {
		document.documentElement.dataset.theme = theme;
		return () => {
			delete document.documentElement.dataset.theme;
		};
	}, [theme]);

	const parsed = Number(rluText.replaceAll(".", ""));
	const rlu = rluText.trim() === "" || !Number.isInteger(parsed) || parsed < 0 ? null : parsed;

	return (
		<div className="min-h-dvh">
			<AppBar context="Sistema de diseño · uso interno">
				<Button
					variant="secondary"
					icon={theme === "day" ? <MoonIcon size={18} /> : <SunIcon size={18} />}
					onClick={() => setTheme(theme === "day" ? "night" : "day")}
					aria-pressed={theme === "night"}
					aria-label="Modo noche"
				>
					<span className="hidden sm:inline">Modo noche</span>
				</Button>
			</AppBar>

			<div className="mx-auto grid max-w-7xl gap-10 px-4 py-8 md:px-6 lg:grid-cols-[12rem_1fr]">
				<nav aria-label="Secciones" className="hidden lg:block">
					<ol className="sticky top-6 flex flex-col border-l border-rule text-sm">
						{SECTIONS.map(([id, label], index) => (
							<li key={id}>
								<a
									href={`#${id}`}
									className="flex gap-3 py-1.5 pl-3 text-graphite no-underline hover:text-ink"
								>
									<span className="font-mono text-2xs leading-5 tabular">
										{String(index + 1).padStart(2, "0")}
									</span>
									{label}
								</a>
							</li>
						))}
					</ol>
				</nav>

				<main className="flex min-w-0 flex-col gap-14">
					<header className="flex flex-col gap-3">
						<p className="eyebrow">Dirección visual</p>
						<h1 className="text-3xl font-semibold">Sistema de diseño</h1>
						<p className="max-w-prose text-graphite">
							Un instrumento clínico calibrado, con la paleta azul de Medical. Cada pieza de esta
							página es la que usa la aplicación. Los umbrales y metas que aparecen son{" "}
							<strong>ejemplos</strong> de la semilla, pendientes de validación por el Comité.
						</p>
					</header>

					<Section id="principios" title="Principios">
						<ol className="grid gap-px overflow-hidden border border-rule bg-rule md:grid-cols-3">
							{[
								[
									"Números protagonistas",
									"RLU, códigos y horas en mono con cifras tabulares. Se comparan de un vistazo.",
								],
								[
									"Estado con icono y texto",
									"Nunca solo color. Cumple y No cumple siempre se leen.",
								],
								[
									"Hecho para el lugar",
									"56 px y la acción en la zona del pulgar en campo; densidad y teclado en escritorio.",
								],
							].map(([title, body], i) => (
								<li key={title} className="flex flex-col gap-2 bg-paper p-5">
									<span className="font-mono text-2xs text-graphite">
										{String(i + 1).padStart(2, "0")}
									</span>
									<p className="font-semibold">{title}</p>
									<p className="text-sm text-graphite">{body}</p>
								</li>
							))}
						</ol>
					</Section>

					<Section
						id="color"
						title="Color"
						intro="Papel y tinta en azul. El azul de marca se usa plano. El azul claro solo rellena detrás de texto en tinta. Contraste medido sobre papel claro (WCAG AA ≥ 4,5:1 para texto, ≥ 3:1 para controles)."
					>
						<div
							className="overflow-x-auto"
							tabIndex={0}
							role="region"
							aria-label="Tabla de colores (desplazable)"
						>
							<table className="w-full min-w-[40rem] border-collapse text-sm">
								<thead>
									<tr className="border-b border-ink text-left">
										<th scope="col" className="eyebrow py-2 pr-4 font-semibold">
											Muestra
										</th>
										<th scope="col" className="eyebrow py-2 pr-4 font-semibold">
											Token
										</th>
										<th scope="col" className="eyebrow py-2 pr-4 font-semibold">
											Claro
										</th>
										<th scope="col" className="eyebrow py-2 pr-4 font-semibold">
											Noche
										</th>
										<th scope="col" className="eyebrow py-2 pr-4 font-semibold">
											Uso
										</th>
										<th scope="col" className="eyebrow py-2 text-right font-semibold">
											Contraste
										</th>
									</tr>
								</thead>
								<tbody>
									{COLORS.map((c) => (
										<tr key={c.token} className="border-b border-rule">
											<td className="py-2 pr-4">
												<span
													className="block h-8 w-14 rounded-xs border border-rule"
													style={{ background: `var(--color-${c.token})` }}
												/>
											</td>
											<td className="py-2 pr-4 font-mono">--{c.token}</td>
											<td className="py-2 pr-4 font-mono text-graphite">{c.day}</td>
											<td className="py-2 pr-4 font-mono text-graphite">{c.night}</td>
											<td className="py-2 pr-4">{c.use}</td>
											<td className="py-2 text-right font-mono">{c.contrast ?? "—"}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</Section>

					<Section
						id="tipografia"
						title="Tipografía"
						intro="Atkinson Hyperlegible Next para la interfaz y Mono para cifras y códigos. Se diseñaron para que 1, l e I, o 0 y O no se confundan: con guantes, reflejos y prisa, leer mal un código de equipo es un error real."
					>
						<div className="grid gap-8 xl:grid-cols-[1fr_18rem]">
							<ol className="flex flex-col">
								{TYPE_SCALE.map((t) => (
									<li
										key={t.token}
										className="grid grid-cols-[5rem_1fr] items-baseline gap-4 border-b border-rule py-3"
									>
										<span className="font-mono text-2xs text-graphite">
											{t.token}
											<br />
											{t.size}
										</span>
										<span
											className={
												t.token === "2xs"
													? "eyebrow text-ink"
													: t.mono
														? "font-mono font-semibold"
														: ""
											}
											style={{
												fontSize: `var(--text-${t.token})`,
												lineHeight: `var(--text-${t.token}--line-height)`,
											}}
										>
											{t.sample}
										</span>
									</li>
								))}
							</ol>
							<Specimen label="Caracteres que no se confunden">
								<div className="flex flex-col gap-3 border border-rule bg-paper-sunk p-4">
									<p className="font-mono text-2xl">1 l I · 0 O o</p>
									<p className="font-mono text-lg">VM-07 · BI-23 · DES-2026-001101</p>
									<p className="text-sm text-graphite">
										Las cifras comparables usan <span className="font-mono">tabular-nums</span>: las
										columnas de RLU quedan alineadas.
									</p>
								</div>
							</Specimen>
						</div>
					</Section>

					<Section
						id="reticula"
						title="Retícula y forma"
						intro="Retícula de 4 px, esquinas casi rectas y líneas de 1 px en lugar de sombras. La sombra se reserva para lo que flota: menús y diálogos."
					>
						<div className="grid gap-8 md:grid-cols-3">
							<Specimen label="Espaciado (múltiplos de 4)">
								<ul className="flex flex-col gap-2">
									{[4, 8, 12, 16, 24, 32, 48].map((n) => (
										<li key={n} className="flex items-center gap-3">
											<span className="w-8 font-mono text-2xs text-graphite tabular">{n}</span>
											<span className="h-3 bg-brand" style={{ width: n * 2 }} />
										</li>
									))}
								</ul>
							</Specimen>
							<Specimen label="Radios">
								<div className="flex gap-4">
									{[
										["xs", "2 px"],
										["sm", "3 px"],
										["md", "4 px"],
									].map(([token, size]) => (
										<div key={token} className="flex flex-col items-center gap-2">
											<span
												className="block size-14 border border-ink bg-paper-sunk"
												style={{ borderRadius: `var(--radius-${token})` }}
											/>
											<span className="font-mono text-2xs text-graphite">{size}</span>
										</div>
									))}
								</div>
							</Specimen>
							<Specimen label="Capas">
								<div className="relative h-28">
									<div className="absolute inset-0 border border-rule bg-paper-sunk p-3 text-xs text-graphite">
										Superficie: filete de 1 px
									</div>
									<div className="absolute right-3 bottom-3 w-40 rounded-md border border-rule bg-paper-raised p-3 text-xs shadow-(--shadow-float)">
										Capa flotante: sombra
									</div>
								</div>
							</Specimen>
						</div>
					</Section>

					<Section
						id="acciones"
						title="Acciones"
						intro="Botones en infinitivo. En campo miden 56 px y la acción principal ocupa el ancho, en la zona del pulgar. En escritorio miden 36 px."
					>
						<div className="grid gap-10 lg:grid-cols-[22rem_1fr]">
							<Specimen label="Campo · teléfono con guantes">
								<div className="flex flex-col gap-3 border border-rule bg-paper-sunk p-4">
									<Button size="field" block icon={<FloppyDiskIcon size={24} />}>
										Registrar lectura
									</Button>
									<div className="grid grid-cols-2 gap-3">
										<Button size="field" variant="secondary" icon={<QrCodeIcon size={24} />}>
											Escanear
										</Button>
										<Button size="field" variant="secondary" icon={<CameraIcon size={24} />}>
											Foto
										</Button>
									</div>
								</div>
							</Specimen>
							<Specimen label="Escritorio">
								<div className="flex flex-wrap items-center gap-3">
									<Button icon={<ArrowRightIcon size={16} />}>Programar OD</Button>
									<Button variant="secondary">Exportar a Excel</Button>
									<Button variant="quiet">Ver hoja de vida</Button>
									<Button variant="danger" icon={<TrashIcon size={16} />}>
										Cancelar OD
									</Button>
									<Button disabled>Firmar entrega</Button>
								</div>
							</Specimen>
						</div>
					</Section>

					<Section
						id="campos"
						title="Campos"
						intro="La etiqueta siempre está visible. El error dice qué pasó y cómo resolverlo, y se anuncia al lector de pantalla."
					>
						<div className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
							<Field
								label="Usuario"
								autoComplete="username"
								defaultValue="carlos.rojas"
								hint="Lo entrega el Administrador."
							/>
							<Field
								label="Lote de hisopos"
								defaultValue="UXL-24B20"
								error="El lote no existe en el catálogo. Revisa la etiqueta de la caja o pide al Líder que lo registre."
							/>
							<Segmented
								legend="Tipo de activo"
								value={segment}
								onChange={setSegment}
								options={[
									{ value: "room", label: "Habitación" },
									{ value: "equipment", label: "Equipo" },
								]}
							/>
						</div>
					</Section>

					<Section
						id="estados"
						title="Estados"
						intro="Resultado de la lectura y estado de la OD. Siempre icono y texto; el color solo refuerza."
					>
						<div className="grid gap-8 lg:grid-cols-[18rem_1fr]">
							<Specimen label="Resultado de lectura">
								<div className="flex flex-col items-start gap-3">
									<div className="flex flex-wrap gap-2">
										<MeetsTag meets />
										<MeetsTag meets={false} />
									</div>
									<div className="flex flex-wrap gap-2">
										<MeetsTag meets solid />
										<MeetsTag meets={false} solid />
									</div>
									<RoundBadge round="none" signatures={0} />
									<RoundBadge round="draft" signatures={2} />
									<RoundBadge round="review" signatures={2} />
									<RoundBadge round="signed" signatures={3} />
								</div>
							</Specimen>
							<Specimen label="Estado de la orden de desincrustación">
								<ul className="flex flex-wrap gap-2">
									{WORK_ORDER_STATUSES.map((s) => (
										<li key={s}>
											<OrderStateBadge status={s} />
										</li>
									))}
								</ul>
							</Specimen>
						</div>
					</Section>

					<Section
						id="movimiento"
						title="Movimiento"
						intro="Anima lo que cambia: la cifra que sube, el avance que se dibuja, la fila que entra o sale. Dura menos de un segundo y se apaga cuando el dispositivo pide menos movimiento."
					>
						<div className="grid items-start gap-10 md:grid-cols-3">
							<Specimen label="Cifra y avance">
								<Field
									label="Realizadas de 200"
									inputMode="numeric"
									value={rluText}
									onChange={(e) => setRluText(e.target.value)}
								/>
								<div className="mt-4">
									<ProgressRing value={(rlu ?? 0) / 200} label={`${rlu ?? 0} de 200`}>
										<CountUp value={rlu ?? 0} className="font-mono text-2xl font-semibold" />
									</ProgressRing>
								</div>
							</Specimen>
							<Specimen label="Confirmación">
								<span key={rluText} className="text-ok">
									<DrawnCheck size={56} />
								</span>
							</Specimen>
							<Specimen label="Carga">
								<SkeletonList rows={2} label="Ejemplo de carga" />
							</Specimen>
						</div>
					</Section>

					<Section
						id="indicadores"
						title="Indicadores"
						intro="Cifra, meta, variación frente al periodo anterior y mini tendencia. La flecha indica dirección; el color indica si mejora."
					>
						<div className="grid gap-x-8 gap-y-10 sm:grid-cols-2 xl:grid-cols-4">
							<Indicator
								label="Cumplimiento del programa"
								value={0.931}
								target={0.95}
								previous={0.917}
								trend={[0.88, 0.9, 0.89, 0.92, 0.917, 0.931]}
								targetIsExample
							/>
							<Indicator
								label="Luminometría conforme a la primera"
								value={0.904}
								target={0.85}
								previous={0.801}
								trend={[0.81, 0.82, 0.78, 0.8, 0.9, 0.904]}
								targetIsExample
							/>
							<Indicator
								label="Realizadas a tiempo"
								value={0.884}
								target={0.9}
								previous={0.896}
								trend={[0.86, 0.87, 0.9, 0.91, 0.896, 0.884]}
								targetIsExample
							/>
						</div>
					</Section>

					<Section
						id="tablas"
						title="Tablas"
						intro="Densas y tranquilas: filas de 44 px, cifras en mono alineadas a la derecha y filete de 1 px. En teléfono se desplazan horizontalmente sin romper columnas."
					>
						<div
							className="overflow-x-auto border-t border-ink"
							tabIndex={0}
							role="region"
							aria-label="Tabla de ejemplo (desplazable)"
						>
							<table className="w-full min-w-[46rem] border-collapse text-sm">
								<caption className="sr-only">
									Órdenes de desincrustación de hoy, Sede Kennedy
								</caption>
								<thead>
									<tr className="border-b border-rule text-left">
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											OD
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Activo
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Servicio
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 font-semibold">
											Estado
										</th>
										<th scope="col" className="eyebrow py-2.5 pr-4 text-right font-semibold">
											RLU
										</th>
										<th scope="col" className="eyebrow py-2.5 text-right font-semibold">
											Hora
										</th>
									</tr>
								</thead>
								<tbody>
									{ORDERS.map((o) => (
										<tr key={o.code} className="h-11 border-b border-rule hover:bg-paper-sunk">
											<td className="pr-4 font-mono">{o.code}</td>
											<td className="pr-4 font-semibold">{o.asset}</td>
											<td className="pr-4 text-graphite">{o.unit}</td>
											<td className="pr-4">
												<OrderStateBadge status={o.status} />
											</td>
											<td className="pr-4 text-right font-mono">
												{o.rlu === null ? "—" : formatInteger(o.rlu)}
											</td>
											<td className="text-right font-mono text-graphite">
												<time dateTime={o.at}>{formatDateTime(o.at).slice(11)}</time>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</Section>

					<Section
						id="mensajes"
						title="Mensajes"
						intro="Junto a la acción que los produjo, no en avisos flotantes. Trato de tú, cortos y con el siguiente paso."
					>
						<div className="grid items-start gap-6 lg:grid-cols-2">
							<Message tone="ok" title="Ronda guardada">
								Cubículo UCI 204 queda pendiente de las firmas.
							</Message>
							<Message tone="caution" title="Una superficie no cumple">
								Limpia de nuevo la superficie y anota la segunda medición. El informe muestra las
								dos.
							</Message>
							<Message tone="fail" title="No se pudo sincronizar">
								Sin conexión desde las 14:20. Las 3 rondas quedaron guardadas en el teléfono y se
								enviarán al recuperar la señal.
							</Message>
							<EmptyState
								title="No hay visitas pendientes"
								action={<Button variant="secondary">Ver la programación</Button>}
							>
								Todo lo programado con estos filtros está al día.
							</EmptyState>
						</div>
					</Section>
				</main>
			</div>
		</div>
	);
}
