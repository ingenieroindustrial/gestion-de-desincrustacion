import { CaretDownIcon, CaretRightIcon, NotePencilIcon } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import { formatIsoDay } from "../../../shared/format.ts";
import { dueLabel } from "../../../shared/work-order/overdue.ts";
import { buttonClasses, Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { step } from "../../ui/motion.tsx";
import { OrderStateBadge } from "../../ui/OrderStateBadge.tsx";
import { RoundBadge } from "../../ui/RoundBadge.tsx";
import type { OrderItem } from "../schedule/api.ts";
import { QuickRound, type QuickSaved } from "./QuickRound.tsx";

/** Una visita de la lista de rondas: se llena ahí mismo o se abre completa. */
export function RoundRow({
	order: o,
	index,
	today,
	open,
	canFill,
	onToggle,
	onSaved,
}: {
	order: OrderItem;
	index: number;
	today: string;
	open: boolean;
	canFill: boolean;
	onToggle: () => void;
	onSaved: (saved: QuickSaved) => void;
}) {
	const panel = `llenar-${o.id}`;
	return (
		<li className="rise surface flex flex-col gap-4 p-4" style={step(index)}>
			<div className="grid items-center gap-x-4 gap-y-3 sm:grid-cols-[1fr_auto] lg:grid-cols-[1fr_auto_auto]">
				<div className="flex min-w-0 flex-col">
					<span className="font-mono text-lg leading-tight font-semibold">{o.assetCode}</span>
					<span className="text-sm lg:truncate">{o.assetName}</span>
					<span className="text-sm text-graphite">
						{o.unitName} · {o.floorName}
					</span>
				</div>
				<div className="flex gap-1.5 text-sm max-sm:flex-wrap max-sm:items-center max-sm:justify-between sm:flex-col sm:items-end">
					<OrderStateBadge status={o.status} scheduledDate={o.scheduledDate} />
					<span className="tabular text-graphite">
						{o.status === "scheduled"
							? dueLabel(o.scheduledDate, today)
							: formatIsoDay(o.scheduledDate)}
					</span>
					{(o.round === "draft" || o.round === "review") && (
						<RoundBadge round={o.round} signatures={o.signatures} />
					)}
				</div>
				<div className="flex flex-wrap gap-2 max-lg:col-span-full max-sm:grid max-sm:grid-cols-2">
					{canFill && (
						<Button
							variant={open ? "secondary" : "primary"}
							className="min-h-12"
							icon={open ? <CaretDownIcon size={18} /> : <NotePencilIcon size={18} />}
							aria-expanded={open}
							aria-controls={panel}
							onClick={onToggle}
						>
							{open ? "Cerrar" : o.round === "draft" ? "Corregir aquí" : "Llenar aquí"}
							<span className="sr-only"> {o.assetCode}</span>
						</Button>
					)}
					<Link
						to="/ronda/$id"
						params={{ id: o.id }}
						className={cx(buttonClasses(canFill ? "quiet" : "secondary"), "min-h-12")}
					>
						{canFill ? "Ronda completa" : "Ver la ronda"}
						<span className="sr-only"> de {o.assetCode}</span>
						<CaretRightIcon aria-hidden="true" size={18} />
					</Link>
				</div>
			</div>
			{open && (
				<div id={panel} className="rise">
					<QuickRound id={o.id} onSaved={onSaved} />
				</div>
			)}
		</li>
	);
}
