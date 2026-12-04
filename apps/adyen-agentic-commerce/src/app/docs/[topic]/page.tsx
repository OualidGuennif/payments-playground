// Spec: knowledge/components/adyen-agentic-commerce.md
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DOCS, docBySlug, HOW_TO_READ, MOVED } from "@/components/docs/content";
import { Rich } from "@/components/docs/Rich";
import { SequenceDiagram } from "@/components/docs/SequenceDiagram";
import { TryIt } from "@/components/docs/TryIt";
import { WebMcpCheck } from "@/components/docs/WebMcpCheck";

type Params = Promise<{ topic: string }>;

export const dynamicParams = false;
// The earlier pages' addresses are built too, each as a redirect to the page that took its subject.
export const generateStaticParams = () =>
  [...DOCS.map((d) => d.slug), ...Object.keys(MOVED)].map((topic) => ({ topic }));

export async function generateMetadata({ params }: { params: Params }) {
  const doc = docBySlug((await params).topic);
  return { title: doc ? `${doc.title} · Docs` : "Docs" };
}

export default async function DocPage({ params }: { params: Params }) {
  const { topic } = await params;
  const moved = MOVED[topic];
  if (moved) redirect(`/docs/${moved}`);
  const doc = docBySlug(topic);
  if (!doc) notFound();
  const at = DOCS.indexOf(doc);
  const before = DOCS[at - 1];
  const after = DOCS[at + 1];
  return (
    <article className="space-y-8">
      <header className="max-w-[68ch] space-y-2">
        <p className="eyebrow">Docs</p>
        <h1 className="text-3xl">{doc.title}</h1>
        <p className="text-muted">
          <Rich text={doc.intro} />
        </p>
        <p className="text-xs text-muted">{HOW_TO_READ}</p>
      </header>

      <SequenceDiagram title={`${doc.title}: ${doc.short}`} actors={doc.actors} steps={doc.steps} />

      <section className="panel space-y-2">
        <h2 className="text-lg">Summary</h2>
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
          {doc.summary.map((item) => (
            <li key={item.slice(0, 40)}>
              <Rich text={item} />
            </li>
          ))}
        </ul>
      </section>

      {doc.notes.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {doc.notes.map((note) => (
            <section key={note.title} id={note.id} className="panel scroll-mt-24 space-y-2">
              <h2 className="text-lg">{note.title}</h2>
              {note.body.map((p) => (
                <p key={p.slice(0, 40)} className="text-sm text-muted">
                  <Rich text={p} />
                </p>
              ))}
              {note.figure ? (
                <figure className="space-y-2 pt-1">
                  <img
                    src={note.figure.src}
                    width={note.figure.width}
                    height={note.figure.height}
                    alt={note.figure.alt}
                    loading="lazy"
                    className="h-auto w-full max-w-[15rem] rounded-2xl border border-line"
                  />
                  <figcaption className="text-xs text-muted">{note.figure.caption}</figcaption>
                </figure>
              ) : null}
            </section>
          ))}
        </div>
      ) : null}

      {doc.slug === "webmcp" ? <WebMcpCheck /> : null}
      {doc.tries.length ? <TryIt requests={doc.tries} /> : null}

      <section className="panel flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">Back Office log</p>
        <div className="flex flex-wrap gap-2">
          {doc.channels.map((channel) => (
            <a
              key={channel}
              href={`/back-office?tab=log&channel=${channel}`}
              className="btn-ghost px-4"
            >
              Log: {channel}
            </a>
          ))}
        </div>
      </section>

      <nav aria-label="More docs" className="grid gap-3 sm:grid-cols-2">
        {before ? (
          <Link href={`/docs/${before.slug}`} className="panel block hover:border-ink">
            <span className="block text-xs text-muted">Previous</span>
            <span className="block font-medium">{before.title}</span>
          </Link>
        ) : (
          <Link href="/docs" className="panel block hover:border-ink">
            <span className="block text-xs text-muted">Back to</span>
            <span className="block font-medium">The 5 journeys</span>
          </Link>
        )}
        {after ? (
          <Link href={`/docs/${after.slug}`} className="panel block text-right hover:border-ink">
            <span className="block text-xs text-muted">Next</span>
            <span className="block font-medium">{after.title}</span>
          </Link>
        ) : null}
      </nav>
    </article>
  );
}
