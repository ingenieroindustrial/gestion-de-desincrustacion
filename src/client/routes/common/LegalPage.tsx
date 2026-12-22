import { useQuery } from "@tanstack/react-query";
import { formatDateTime } from "../../../shared/format.ts";
import { LEGAL_SECTIONS } from "../../../shared/legal.ts";
import { api } from "../../lib/api.ts";
import { Message } from "../../ui/Message.tsx";
import { PageHeader } from "./PageHeader.tsx";

interface LegalPolicy {
	version: number;
	title: string;
	body: string;
	isExample: boolean;
	publishedAt: string;
}

/** Aviso legal completo: uso, datos personales, trazabilidad y la política de firma vigente. */
export function LegalPage() {
	const policy = useQuery({
		queryKey: ["legal"],
		queryFn: () => api<{ policy: LegalPolicy | null }>("/legal"),
	});
	const current = policy.data?.policy;
	return (
		<>
			<PageHeader title="Aviso legal" eyebrow="Gestión de Desincrustación" />
			<div className="flex max-w-3xl flex-col gap-4 px-4 py-6 md:px-8">
				{LEGAL_SECTIONS.map((s) => (
					<section key={s.title} className="surface flex flex-col gap-2 p-5">
						<h2 className="text-lg font-semibold">{s.title}</h2>
						{s.paragraphs.map((p) => (
							<p key={p}>{p}</p>
						))}
					</section>
				))}
				{policy.isError && (
					<Message tone="fail" title="No se pudo cargar la política de firma">
						Revise la conexión y recargue la página.
					</Message>
				)}
				{current && (
					<section className="surface flex flex-col gap-2 p-5">
						<h2 className="text-lg font-semibold">{current.title}</h2>
						<p className="text-sm text-graphite">
							Versión {current.version}, publicada el {formatDateTime(current.publishedAt)}
						</p>
						<p className="whitespace-pre-line">{current.body}</p>
					</section>
				)}
			</div>
		</>
	);
}
