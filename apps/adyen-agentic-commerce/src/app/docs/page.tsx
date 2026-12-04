// Spec: knowledge/components/adyen-agentic-commerce.md
import Link from "next/link";
import { COMPARED, DOCS, OVERVIEW_INTRO } from "@/components/docs/content";
import { Rich } from "@/components/docs/Rich";
import { config } from "@/server/core/config";

// PUBLIC_ORIGIN is read per request so one image serves any origin.
export const dynamic = "force-dynamic";

export const metadata = { title: "Docs" };

export default function Docs() {
  const o = config().publicOrigin;
  const endpoints: [string, string][] = [
    ["MCP server", `${o}/mcp`],
    ["Code Mode (MCP)", `${o}/mcp/code`],
    ["PAP discovery", `${o}/.well-known/poppy.json`],
    ["PAP tasks", `${o}/poppy/tasks`],
    ["UCP profile", `${o}/.well-known/ucp`],
    ["UCP REST", `${o}/ucp/v1`],
    ["OpenAPI", `${o}/ucp/v1/openapi.json`],
    ["Authorization server", `${o}/.well-known/oauth-authorization-server`],
    ["Protected resource", `${o}/.well-known/oauth-protected-resource/mcp`],
    ["Device sign-in", `${o}/device`],
  ];
  return (
    <div className="space-y-8">
      <header className="max-w-[68ch] space-y-2">
        <p className="eyebrow">Docs</p>
        <h1 className="text-3xl">The 5 journeys</h1>
        <p className="text-muted">{OVERVIEW_INTRO}</p>
      </header>

      <ul className="grid gap-3">
        {DOCS.map((d) => (
          <li key={d.slug} className="panel grid gap-3 lg:grid-cols-[13rem_minmax(0,1fr)]">
            <div className="space-y-1">
              <h2 className="text-lg">
                <Link className="underline" href={`/docs/${d.slug}`}>
                  {d.title}
                </Link>
              </h2>
              <p className="text-sm text-muted">{d.short}</p>
            </div>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              {COMPARED.map(([key, label]) => (
                <div key={key} className="space-y-0.5">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd>
                    <Rich text={d.compare[key]} />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>

      <section className="panel space-y-3">
        <h2 className="text-xl">Endpoints</h2>
        <dl className="space-y-2 text-sm">
          {endpoints.map(([k, v]) => (
            <div key={k} className="grid gap-1 sm:grid-cols-[12rem_1fr]">
              <dt className="text-muted">{k}</dt>
              <dd className="break-all">
                <a className="underline" href={v}>
                  {v}
                </a>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
