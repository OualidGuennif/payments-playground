"use client";
// Spec: knowledge/components/adyen-digital.md
// The console's Feedback tab (ADR-037). A message is a React text node and nothing else: no HTML,
// no Markdown, no link made from a URL in it, so a message cannot lead the reader anywhere. A
// screenshot is shown from the console route that serves it with its proved type and a sandbox
// policy; a HEIC the browser cannot draw falls back to a download.
import { consoleCall } from "@suite/ui/ConsoleShell.tsx";
import { useCallback, useEffect, useId, useRef, useState } from "react";

type Attachment = { id: string; kind: "png" | "jpeg" | "heic"; bytes: number };
type Entry = {
  id: string;
  topic: string;
  status: Status;
  message: string;
  createdAt: string;
  attachments: Attachment[];
};
type Usage = { entries: number; maxEntries: number; bytes: number; maxBytes: number };
type Answer = { items: Entry[]; usage: Usage; topics: Record<string, string> };

const STATUSES = ["new", "reviewed", "archived"] as const;
type Status = (typeof STATUSES)[number];
const STATUS_LABELS: Record<Status, string> = {
  new: "New",
  reviewed: "Reviewed",
  archived: "Archived",
};
const MB = 1024 * 1024;

const attachmentUrl = (entry: Entry, attachment: Attachment) =>
  `/api/console/feedback/${entry.id}/attachments/${attachment.id}`;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Shot(props: {
  entry: Entry;
  attachment: Attachment;
  index: number;
  onView: (src: string, alt: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const src = attachmentUrl(props.entry, props.attachment);
  const alt = `Screenshot ${props.index + 1}`;
  if (failed)
    return (
      <div className="feedback-thumb feedback-thumb--file">
        <span>{props.attachment.kind === "heic" ? "Apple HEIC image" : "Image"}</span>
        <a className="console-button" href={`${src}?download=1`} download>
          Download to inspect
        </a>
      </div>
    );
  return (
    <button type="button" className="feedback-thumb" onClick={() => props.onView(src, alt)}>
      <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
    </button>
  );
}

function Lightbox(props: { src: string; alt: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively.
    <dialog
      ref={dialog}
      className="feedback-lightbox"
      aria-label={props.alt}
      onClose={props.onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
    >
      <img src={props.src} alt={props.alt} />
      <button
        type="button"
        className="console-button feedback-lightbox__close"
        onClick={() => dialog.current?.close()}
      >
        Close
      </button>
    </dialog>
  );
}

export function ConsoleFeedback() {
  const ids = useId();
  const [topic, setTopic] = useState("");
  const [status, setStatus] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState<string>();
  const [viewing, setViewing] = useState<{ src: string; alt: string }>();

  const load = useCallback(async () => {
    setLoading(true);
    const query = new URLSearchParams();
    if (topic) query.set("topic", topic);
    if (status) query.set("status", status);
    const result = await consoleCall<Answer>(`/feedback${query.size > 0 ? `?${query}` : ""}`);
    setLoading(false);
    if (result.data) {
      setAnswer(result.data);
      setError(undefined);
    } else setError(result.error);
  }, [topic, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (entry: Entry, next: Status) => {
    const result = await consoleCall(`/feedback/${entry.id}`, {
      method: "PATCH",
      body: { status: next },
    });
    if (result.error) setError(result.error);
    else void load();
  };

  const remove = async (entry: Entry) => {
    setConfirming(undefined);
    const result = await consoleCall(`/feedback/${entry.id}`, { method: "DELETE" });
    if (result.error) setError(result.error);
    else void load();
  };

  const usage = answer?.usage;
  const topics = answer?.topics ?? {};

  return (
    <div className={loading ? "feedback-console is-loading" : "feedback-console"}>
      <div className="console-filters">
        <div className="feedback-console__filters">
          <div className="field">
            <label htmlFor={`${ids}-topic`}>Topic</label>
            <select id={`${ids}-topic`} value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">All topics</option>
              {Object.entries(topics).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${ids}-status`}>Status</label>
            <select id={`${ids}-status`} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any status</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {usage ? (
          <div className="feedback-quota">
            <label htmlFor={`${ids}-quota`}>Screenshots on disk</label>
            <meter
              id={`${ids}-quota`}
              min={0}
              max={usage.maxBytes}
              value={usage.bytes}
              high={usage.maxBytes * 0.8}
            />
            <span className="console-muted">
              {(usage.bytes / MB).toFixed(1)} / {Math.round(usage.maxBytes / MB)} MB ·{" "}
              {usage.entries} / {usage.maxEntries} entries
            </span>
          </div>
        ) : null}
      </div>
      {error ? (
        <p className="console-error" role="alert">
          {error}
        </p>
      ) : null}
      {answer && answer.items.length === 0 ? (
        <p className="console-muted">No feedback here yet.</p>
      ) : null}
      <ol className="feedback-entries">
        {answer?.items.map((entry) => (
          <li key={entry.id}>
            <article className="feedback-entry" aria-labelledby={`${ids}-${entry.id}`}>
              <header className="feedback-entry__head">
                <h3 id={`${ids}-${entry.id}`}>{topics[entry.topic] ?? entry.topic}</h3>
                <span className={`feedback-status feedback-status--${entry.status}`}>
                  {STATUS_LABELS[entry.status]}
                </span>
                <time className="console-muted" dateTime={entry.createdAt}>
                  {when(entry.createdAt)}
                </time>
              </header>
              <p className="feedback-entry__message">{entry.message}</p>
              {entry.attachments.length > 0 ? (
                <div className="feedback-entry__shots">
                  {entry.attachments.map((attachment, index) => (
                    <Shot
                      key={attachment.id}
                      entry={entry}
                      attachment={attachment}
                      index={index}
                      onView={(src, alt) => setViewing({ src, alt })}
                    />
                  ))}
                </div>
              ) : null}
              <footer className="feedback-entry__actions">
                {STATUSES.filter((value) => value !== entry.status).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="console-button"
                    onClick={() => void changeStatus(entry, value)}
                  >
                    {value === "new" ? "Mark as new" : `Mark ${STATUS_LABELS[value].toLowerCase()}`}
                  </button>
                ))}
                {confirming === entry.id ? (
                  <>
                    <button
                      type="button"
                      className="console-button feedback-entry__delete"
                      onClick={() => void remove(entry)}
                    >
                      Delete for good
                    </button>
                    <button
                      type="button"
                      className="console-button"
                      onClick={() => setConfirming(undefined)}
                    >
                      Keep it
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="console-button feedback-entry__delete"
                    onClick={() => setConfirming(entry.id)}
                  >
                    Delete
                  </button>
                )}
              </footer>
            </article>
          </li>
        ))}
      </ol>
      {viewing ? (
        <Lightbox src={viewing.src} alt={viewing.alt} onClose={() => setViewing(undefined)} />
      ) : null}
    </div>
  );
}
