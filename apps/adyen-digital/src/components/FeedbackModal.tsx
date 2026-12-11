"use client";
// Spec: knowledge/components/adyen-digital.md
// The header's Feedback button and its dialog (ADR-037): a topic, a plain-text message and up to
// four screenshots, sent to POST /api/digital/feedback. The dialog is a native modal <dialog>, so
// the page behind it is inert and Escape closes it; a click on the backdrop closes it too.
// ?feedback=1 (with an optional &topic=) opens it once, which is how the styling toolbar links here.
import {
  cleanMessage,
  FEEDBACK_TOPICS,
  type FeedbackTopic,
  isFeedbackTopic,
  MESSAGE_MAX,
  MESSAGE_MIN,
  messageLength,
} from "@suite/platform/feedback-text.ts";
import { readCookie } from "@suite/ui/client.ts";
import { type ChangeEvent, type FormEvent, useEffect, useId, useRef, useState } from "react";

const MAX_FILES = 4;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MIN_DWELL_MS = 2000;
const ACCEPT = ".png,.jpg,.jpeg,.heic,.heif,image/png,image/jpeg,image/heic,image/heif";
const PICTURE = /\.(png|jpe?g|heic|heif)$/i;
const TOPICS = Object.entries(FEEDBACK_TOPICS) as [FeedbackTopic, string][];

type Shot = { id: number; file: File; url: string };

function BubbleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5zM8 10h8M8 13h5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<FeedbackTopic>("general");

  // Read once: the two parameters leave the address at once, so a reload does not reopen it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("feedback") !== "1") return;
    const asked = url.searchParams.get("topic");
    if (isFeedbackTopic(asked)) setTopic(asked);
    url.searchParams.delete("feedback");
    url.searchParams.delete("topic");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    setOpen(true);
  }, []);

  return (
    <>
      <button
        type="button"
        className="shell-dock__action"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <BubbleIcon />
        <span className="shell-dock__action-label">Feedback</span>
      </button>
      {open ? (
        <FeedbackDialog
          initialTopic={topic}
          onClose={() => {
            setOpen(false);
            setTopic("general");
          }}
        />
      ) : null}
    </>
  );
}

function FeedbackDialog(props: { initialTopic: FeedbackTopic; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const opened = useRef(0);
  const nextShot = useRef(0);
  const ids = useId();
  const [topic, setTopic] = useState<FeedbackTopic>(props.initialTopic);
  const [text, setText] = useState("");
  const [trap, setTrap] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const shotsRef = useRef(shots);
  shotsRef.current = shots;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    opened.current = performance.now();
    element.showModal();
    message.current?.focus();
    document.documentElement.classList.add("has-modal");
    return () => {
      document.documentElement.classList.remove("has-modal");
      for (const shot of shotsRef.current) URL.revokeObjectURL(shot.url);
    };
  }, []);

  const length = messageLength(cleanMessage(text));
  const close = () => dialog.current?.close();

  const addFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(event.target.files ?? [])];
    event.target.value = "";
    setError(undefined);
    const room = MAX_FILES - shots.length;
    if (picked.length > room) {
      setError(`Add ${MAX_FILES} screenshots at most.`);
      return;
    }
    for (const file of picked) {
      if (!PICTURE.test(file.name) && !/^image\/(png|jpeg|heic|heif)$/.test(file.type)) {
        setError(`${file.name} is not a PNG, JPEG or HEIC image.`);
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`${file.name} is over 4 MB.`);
        return;
      }
    }
    setShots((current) => [
      ...current,
      ...picked.map((file) => {
        nextShot.current += 1;
        return { id: nextShot.current, file, url: URL.createObjectURL(file) };
      }),
    ]);
  };

  const remove = (shot: Shot) => {
    URL.revokeObjectURL(shot.url);
    setShots((current) => current.filter((item) => item.id !== shot.id));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (length < MESSAGE_MIN) {
      setError(`Write ${MESSAGE_MIN} characters at least.`);
      message.current?.focus();
      return;
    }
    if (length > MESSAGE_MAX) {
      setError(`Keep the message under ${MESSAGE_MAX} characters.`);
      message.current?.focus();
      return;
    }
    const token = readCookie("adyen_csrf");
    if (!token) {
      setError("Reload the page, then send again.");
      return;
    }
    setBusy(true);
    setError(undefined);
    // The server wants two seconds between opening and sending; a quick reader just waits them.
    const waited = performance.now() - opened.current;
    if (waited < MIN_DWELL_MS)
      await new Promise((resolve) => setTimeout(resolve, MIN_DWELL_MS - waited));
    const body = new FormData();
    body.append("topic", topic);
    body.append("message", text);
    body.append("website", trap);
    body.append("dwellMs", String(Math.round(performance.now() - opened.current)));
    for (const shot of shots) body.append("screenshots", shot.file);
    try {
      const response = await fetch("/api/digital/feedback", {
        method: "POST",
        body,
        headers: { "X-CSRF-Token": token },
        credentials: "same-origin",
      });
      if (response.status === 201) {
        setSent(true);
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as { error?: unknown };
      setError(
        typeof payload.error === "string"
          ? payload.error
          : `The feedback was not sent (${response.status}).`,
      );
    } catch {
      setError("No answer from the server. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    // A click on the dialog itself, outside the form, is a click on its backdrop.
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively.
    <dialog
      ref={dialog}
      className="feedback-dialog"
      aria-labelledby={`${ids}-title`}
      onClose={props.onClose}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
    >
      <form className="feedback-form" onSubmit={submit} noValidate>
        <header className="feedback-form__head">
          <h2 id={`${ids}-title`}>Send feedback</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={close}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        {sent ? (
          <div className="feedback-form__done" role="status">
            <p>Thank you. Your feedback reached the playground.</p>
            <button type="button" className="button" onClick={close}>
              Close
            </button>
          </div>
        ) : (
          <>
            <p className="feedback-form__lead">
              What works, what does not, what you would like next. Plain text only: never paste a
              card number or a key.
            </p>
            <div className="field">
              <label htmlFor={`${ids}-topic`}>Topic</label>
              <select
                id={`${ids}-topic`}
                value={topic}
                onChange={(event) => setTopic(event.target.value as FeedbackTopic)}
              >
                {TOPICS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${ids}-message`}>Message</label>
              <textarea
                id={`${ids}-message`}
                ref={message}
                rows={6}
                value={text}
                aria-describedby={`${ids}-count`}
                onChange={(event) => setText(event.target.value)}
              />
              <small
                id={`${ids}-count`}
                className={
                  length > MESSAGE_MAX ? "feedback-form__count is-over" : "feedback-form__count"
                }
              >
                {length} / {MESSAGE_MAX}
              </small>
            </div>
            <div className="field">
              <span id={`${ids}-shots`}>Screenshots</span>
              <small>
                Up to four PNG, JPEG or HEIC files, 4 MB each. PNG and JPEG lose their location and
                camera data here; a HEIC photo keeps its own, so prefer a screenshot.
              </small>
              {shots.length < MAX_FILES ? (
                <label className="button button--secondary button--small feedback-form__pick">
                  Add screenshots
                  <input
                    type="file"
                    multiple
                    accept={ACCEPT}
                    className="feedback-form__file"
                    aria-describedby={`${ids}-shots`}
                    onChange={addFiles}
                  />
                </label>
              ) : null}
              {shots.length > 0 ? (
                <ul className="feedback-shots" aria-labelledby={`${ids}-shots`}>
                  {shots.map((shot, index) => (
                    <li key={shot.id} className="feedback-shot">
                      {broken.has(shot.id) ? (
                        <span className="feedback-shot__card">{shot.file.name}</span>
                      ) : (
                        <img
                          src={shot.url}
                          alt={`Screenshot ${index + 1}`}
                          onError={() => setBroken((current) => new Set(current).add(shot.id))}
                        />
                      )}
                      <button
                        type="button"
                        className="feedback-shot__remove"
                        aria-label={`Remove screenshot ${index + 1}`}
                        onClick={() => remove(shot)}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {/* People never see this field; a script that fills in every field fills it too. */}
            <div className="feedback-trap" aria-hidden="true">
              <label>
                Website
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={trap}
                  onChange={(event) => setTrap(event.target.value)}
                />
              </label>
            </div>
            {error ? (
              <p className="feedback-form__error" role="alert">
                {error}
              </p>
            ) : null}
            <footer className="feedback-form__actions">
              <button type="button" className="button button--quiet" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="button button--primary" disabled={busy}>
                {busy ? "Sending…" : "Send feedback"}
              </button>
            </footer>
          </>
        )}
      </form>
    </dialog>
  );
}
