import { openApiDocument } from "@/server/api/openapi";
import { apiUrl } from "@/server/api/http";

type Labels = {
  endpoints: string;
  parameters: string;
  required: string;
  noParameters: string;
  responses: string;
  openapi: string;
  openapiHint: string;
};

type Operation = {
  operationId: string;
  summary: string;
  description?: string;
  parameters?: { name: string; in: string; required?: boolean; description: string; schema: { enum?: readonly string[] } }[];
  responses: Record<string, { description: string }>;
};

/**
 * The endpoint list on /developers, rendered from the OpenAPI document so the
 * page and the spec cannot disagree. Endpoint descriptions are API reference
 * text and live in the spec, not in the UI message catalogue.
 */
export function EndpointReference({ labels, intro }: { labels: Labels; intro: string }) {
  const doc = openApiDocument();
  const operations = Object.entries(doc.paths).map(([path, item]) => ({ path, op: (item as { get: Operation }).get }));

  return (
    <section aria-labelledby="endpoints-heading" className="container-page pb-16">
      <div className="max-w-3xl">
        <h2 id="endpoints-heading" className="text-2xl font-semibold tracking-tight">
          {labels.endpoints}
        </h2>
        <p className="mt-2 text-muted-foreground">{intro}</p>
        <p className="mt-4 text-sm">
          <a href={apiUrl("/openapi.json")} className="font-medium text-primary underline-offset-4 hover:underline">
            {labels.openapi}
          </a>
          <span className="text-muted-foreground"> — {labels.openapiHint}</span>
        </p>
      </div>
      <div className="mt-8 space-y-6">
        {operations.map(({ path, op }) => {
          const query = (op.parameters ?? []).filter((p) => p.in === "query");
          return (
            <article key={path} id={op.operationId} aria-labelledby={`${op.operationId}-title`} className="rounded-xl border bg-card p-5">
              <h3 id={`${op.operationId}-title`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold">GET</span>
                <code className="font-mono text-sm font-semibold">{path}</code>
                <span className="text-sm text-muted-foreground">{op.summary}</span>
              </h3>
              {op.description ? <p className="mt-2 text-sm">{op.description}</p> : null}
              <h4 className="mt-4 text-sm font-semibold">{labels.parameters}</h4>
              {query.length ? (
                <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
                  {query.map((p) => (
                    <div key={p.name} className="contents">
                      <dt className="font-mono text-xs leading-5">
                        {p.name}
                        {p.required ? <span className="ml-1 text-muted-foreground">({labels.required})</span> : null}
                      </dt>
                      <dd className="text-muted-foreground">
                        {p.description}
                        {p.schema.enum ? <span className="block font-mono text-xs">{p.schema.enum.join(" · ")}</span> : null}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">{labels.noParameters}</p>
              )}
              <h4 className="mt-4 text-sm font-semibold">{labels.responses}</h4>
              <ul className="mt-2 space-y-1 text-sm">
                {Object.entries(op.responses).map(([status, r]) => (
                  <li key={status}>
                    <code className="font-mono text-xs font-semibold">{status}</code>{" "}
                    <span className="text-muted-foreground">{r.description}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}
