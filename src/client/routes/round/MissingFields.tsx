import { cx } from "../../ui/cx.ts";
import type { MissingField } from "../../../shared/round/schemas.ts";

/** Cuántos campos se muestran antes de plegar el resto: un área puede tener más de 20 equipos. */
const VISIBLE = 6;

/** Lleva el foco al campo. `RoundForm` marca cada uno con `data-field`. */
function goTo(field: string) {
	const target = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
	const control = target?.matches("input, textarea")
		? target
		: target?.querySelector<HTMLElement>("input, textarea");
	(target ?? control)?.scrollIntoView({ block: "center" });
	control?.focus({ preventScroll: true });
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Lista de campos por llenar o corregir; cada uno lleva a su lugar en la ronda. */
export function MissingFields({
	items,
	label,
	linked = true,
}: {
	items: readonly MissingField[];
	/** Nombre de la lista para lectores de pantalla. */
	label: string;
	/** Sin el formulario en pantalla, los campos se nombran pero no se enlazan. */
	linked?: boolean;
}) {
	const row = (item: MissingField) => (
		<li key={item.field}>
			{linked ? (
				<button
					type="button"
					className={cx(
						"flex min-h-12 w-full items-center py-1 text-left text-base text-brand underline",
						"decoration-brand/40 underline-offset-4 hover:decoration-brand",
					)}
					onClick={() => goTo(item.field)}
				>
					{capital(item.text)}
				</button>
			) : (
				<span className="block py-1 text-base">{capital(item.text)}</span>
			)}
		</li>
	);
	const rest = items.slice(VISIBLE);
	const columns = "grid gap-x-8 md:grid-cols-2";
	return (
		<div>
			<ul aria-label={label} className={columns}>
				{items.slice(0, VISIBLE).map(row)}
			</ul>
			{rest.length > 0 && (
				<details>
					<summary className="min-h-12 cursor-pointer content-center font-semibold">
						{rest.length === 1 ? "Ver 1 más" : `Ver ${rest.length} más`}
					</summary>
					<ul aria-label={`${label}, los demás`} className={columns}>
						{rest.map(row)}
					</ul>
				</details>
			)}
		</div>
	);
}
