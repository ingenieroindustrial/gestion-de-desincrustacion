import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatDateTime } from "../../../shared/format.ts";
import { api, ApiProblem } from "../../lib/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Message } from "../../ui/Message.tsx";
import { PageHeader } from "../common/PageHeader.tsx";
import { Field, TextArea } from "../../ui/Field.tsx";

interface PolicyRow {
	version: number;
	title: string;
	body: string;
	acceptanceText: string;
	isExample: boolean;
	publishedAt: string | null;
	publishedBy: string | null;
}

/**
 * Política interna de firma electrónica (§4.6, ADR 0023 y 0029). Cada publicación es una
 * versión nueva; la vigente se muestra antes de firmar y queda ligada a la firma.
 */
export function PolicyPage() {
	const queryClient = useQueryClient();
	const { data } = useQuery({
		queryKey: ["admin", "signature-policies"],
		queryFn: () => api<{ policies: PolicyRow[] }>("/admin/signature-policies"),
	});
	const current = data?.policies[0];
	const [title, setTitle] = useState("");
	const [body, setBody] = useState("");
	const [acceptance, setAcceptance] = useState("");
	const [loaded, setLoaded] = useState(false);
	if (current && !loaded) {
		setTitle(current.title.replace(" (EJEMPLO)", ""));
		setBody(current.body);
		setAcceptance(current.acceptanceText);
		setLoaded(true);
	}
	const publish = useMutation({
		mutationFn: () =>
			api<{ version: number }>("/admin/signature-policies", {
				method: "POST",
				body: { title: title.trim(), body: body.trim(), acceptanceText: acceptance.trim() },
			}),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "signature-policies"] }),
	});
	const field = (name: string) =>
		publish.error instanceof ApiProblem ? publish.error.fieldError(name) : undefined;
	return (
		<>
			<PageHeader title="Política de firma electrónica" eyebrow="Administración" />
			<div className="flex max-w-3xl flex-col gap-6 px-4 py-6 md:px-8">
				{current && (
					<Message
						tone={current.isExample ? "caution" : "info"}
						title={`Versión vigente: ${current.version}`}
					>
						{current.isExample
							? "Es un texto de EJEMPLO. Publique la política que apruebe el área jurídica de la clínica."
							: `Publicada el ${current.publishedAt ? formatDateTime(current.publishedAt) : "—"}${current.publishedBy ? ` por ${current.publishedBy}` : ""}.`}
					</Message>
				)}
				<form
					className="flex flex-col gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						publish.mutate();
					}}
				>
					<Field
						label="Título"
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						maxLength={120}
						error={field("title")}
					/>
					<TextArea
						label="Texto de la política"
						value={body}
						onChange={(e) => setBody(e.target.value)}
						maxLength={20000}
						rows={16}
						error={field("body")}
					/>
					<TextArea
						label="Texto de aceptación que ve quien firma"
						value={acceptance}
						onChange={(e) => setAcceptance(e.target.value)}
						maxLength={500}
						error={field("acceptanceText")}
					/>
					<p className="text-sm text-graphite">
						Publicar crea la versión {(current?.version ?? 0) + 1}. Las rondas ya firmadas conservan
						la versión con la que se firmaron.
					</p>
					{publish.isSuccess && (
						<Message tone="ok" title={`Se publicó la versión ${publish.data.version}`} />
					)}
					<Button type="submit" size="field" disabled={publish.isPending}>
						{publish.isPending ? "Publicando…" : "Publicar versión nueva"}
					</Button>
				</form>
				{data && data.policies.length > 1 && (
					<section aria-labelledby="historial" className="flex flex-col gap-2">
						<h2 id="historial" className="eyebrow">
							Versiones anteriores
						</h2>
						<ul>
							{data.policies.slice(1).map((p) => (
								<li key={p.version} className="border-b border-rule py-2 text-sm">
									Versión {p.version} · {p.title}
									{p.publishedAt && ` · ${formatDateTime(p.publishedAt)}`}
								</li>
							))}
						</ul>
					</section>
				)}
			</div>
		</>
	);
}
