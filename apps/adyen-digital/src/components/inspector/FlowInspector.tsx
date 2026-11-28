// Spec: knowledge/components/adyen-digital.md
import { useCopy } from "@suite/ui/useCopy.ts";
import { useRef } from "react";
import { Timeline, type TimelineEntry } from "./Timeline.tsx";

/**
 * The side panel: the run's progress, every event as it lands, and the
 * correlation id to carry into the Back Office. Mounted only while open.
 */
export function FlowInspector(props: {
  entries: TimelineEntry[];
  /** Left out where the page already shows the run's progress (the wiki's demo). */
  steps?: Array<[string, boolean]>;
  correlationId: string | null;
  /** The scroll container, owned by the island so its follow state survives a reopen. */
  body: { current: HTMLDivElement | null };
  follow: { current: boolean };
  /** Left out where the inspector is part of the page and cannot be closed (the wiki's demo). */
  onClose?: () => void;
}) {
  const { entries, steps, correlationId, body, follow, onClose } = props;
  const { copied, copy } = useCopy();
  const lastScrollTop = useRef(0);
  return (
    <aside className="inspector-panel" aria-label="Inspector">
      <header className="inspector-panel__head">
        <h2>
          Inspector
          <span className="live" title="Refreshed every few seconds">
            Live
          </span>
        </h2>
        {onClose ? (
          <button
            type="button"
            className="icon-button"
            aria-label="Close the inspector"
            onClick={onClose}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : null}
      </header>
      {steps ? (
        <ol className="steps" aria-label="Progress">
          {steps.map(([label, done]) => (
            <li key={label} className={done ? "is-done" : undefined}>
              {label}
            </li>
          ))}
        </ol>
      ) : null}
      <div
        className="inspector-panel__body"
        ref={body}
        onScroll={(event) => {
          const element = event.currentTarget;
          const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
          // Only the reader scrolling up stops the follow. A burst of events makes the list
          // taller before the scroll to its end is reported: that is not the reader leaving.
          if (atEnd) follow.current = true;
          else if (element.scrollTop < lastScrollTop.current) follow.current = false;
          lastScrollTop.current = element.scrollTop;
        }}
      >
        <Timeline
          entries={entries}
          empty="Adyen Web callbacks, API calls and webhooks appear here as the checkout runs."
        />
      </div>
      {correlationId ? (
        <footer className="inspector-panel__foot">
          <span>Correlation</span>
          <button type="button" className="text-button mono" onClick={() => copy(correlationId)}>
            {copied === correlationId ? "Copied" : correlationId}
          </button>
        </footer>
      ) : null}
    </aside>
  );
}
