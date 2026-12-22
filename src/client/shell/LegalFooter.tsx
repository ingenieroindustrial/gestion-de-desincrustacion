import { Link } from "@tanstack/react-router";
import { LEGAL_NOTICE } from "../../shared/legal.ts";

/** Nota legal al pie de todas las pantallas (ADR 0034). El enlace exige haber ingresado. */
export function LegalFooter({ link = false }: { link?: boolean }) {
	return (
		<footer className="mt-auto px-4 pt-4 pb-6 text-xs text-graphite md:px-8 print:hidden">
			<div className="border-t border-rule pt-4">
				<p className="max-w-4xl">
					<span className="font-semibold text-ink">Nota legal.</span> {LEGAL_NOTICE}{" "}
					{link && (
						<Link to="/legal" className="inline-block py-1 font-semibold">
							Leer el aviso legal completo
						</Link>
					)}
				</p>
			</div>
		</footer>
	);
}
