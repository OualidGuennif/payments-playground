// Spec: knowledge/components/adyen-digital.md
// The story's drawing (ADR-025). Every part is in the markup; `data-on` lists the scenes it belongs
// to, and wiki-story.css shows a part only in its scenes, so the drawing is complete and correct
// without GSAP. GSAP (PaymentStory) adds the entrances: `.wk-rise` lifts in, `.wk-pop` pops,
// `.wk-grow` grows from the left, and each `.wk-flow` draws its arrow while a packet travels it.
import { useId } from "react";

const PLACES = "s1 s2 s3 s4 s5 s6 s7 s12";

const COLUMNS = [
  { id: "browser", x: 16, title: "Browser", sub: "the shopper's" },
  { id: "server", x: 228, title: "Your server", sub: "you run it" },
  { id: "adyen", x: 440, title: "Adyen", sub: "the payment platform" },
] as const;

/** One message between two places: an arrow, its label, and a packet GSAP sends along it. */
function Flow(props: {
  on: string;
  y: number;
  from: number;
  to: number;
  label: string;
  labelX: number;
  labelY: number;
  kind: "request" | "answer";
  head: string;
}) {
  return (
    <g className={`wk-flow wk-flow--${props.kind}`} data-on={props.on}>
      <path
        className="wk-arrow"
        d={`M${props.from} ${props.y} H${props.to}`}
        pathLength={1}
        markerEnd={`url(#${props.head}-${props.kind})`}
      />
      <text className="wk-flow__label" x={props.labelX} y={props.labelY}>
        {props.label}
      </text>
      <circle
        className="wk-packet"
        cx={props.from}
        cy={props.y}
        r={7}
        data-dx={props.to - props.from}
      />
    </g>
  );
}

function Chip(props: {
  x: number;
  y: number;
  width: number;
  text: string;
  tone?: "ok" | "code" | "amber";
}) {
  return (
    <g className={`wk-chip${props.tone ? ` wk-chip--${props.tone}` : ""}`}>
      <rect x={props.x} y={props.y} width={props.width} height={34} rx={17} />
      <text x={props.x + props.width / 2} y={props.y + 22.5}>
        {props.text}
      </text>
    </g>
  );
}

export function StoryStage(props: { scene: string; captured: boolean; byDesign: string[] }) {
  const head = `wk-head-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  return (
    <svg
      className="wk-svg"
      viewBox="0 0 640 460"
      aria-hidden="true"
      focusable="false"
      data-scene={props.scene}
      data-captured={props.captured ? "yes" : "no"}
    >
      <defs>
        {(["request", "answer"] as const).map((kind) => (
          <marker
            key={kind}
            id={`${head}-${kind}`}
            viewBox="0 0 10 10"
            refX={8}
            refY={5}
            markerWidth={7}
            markerHeight={7}
            orient="auto-start-reverse"
          >
            <path className={`wk-head wk-head--${kind}`} d="M0 0 L10 5 L0 10 z" />
          </marker>
        ))}
      </defs>

      {/* The three places. */}
      {COLUMNS.map((column) => (
        <g key={column.id} data-on={PLACES}>
          <rect
            className={`wk-col wk-col--${column.id}`}
            x={column.x}
            y={40}
            width={184}
            height={400}
            rx={18}
          />
          <text className="wk-col__title" x={column.x + 92} y={76}>
            {column.title}
          </text>
          <text className="wk-col__sub" x={column.x + 92} y={97}>
            {column.sub}
          </text>
        </g>
      ))}
      <g data-on={PLACES}>
        <g className="wk-pop">
          <Chip x={30} y={112} width={156} text="Order · €42.00" />
        </g>
      </g>

      {/* s2, s3: Adyen Web's form, its fields served by Adyen. */}
      <g data-on="s2 s3">
        <g className="wk-rise">
          <rect className="wk-panel" x={30} y={160} width={156} height={160} rx={12} />
          <text className="wk-tag" x={44} y={184}>
            Adyen Web
          </text>
          <rect className="wk-frame" x={42} y={194} width={132} height={30} rx={6} />
          <text className="wk-field" x={52} y={214}>
            Card number
          </text>
          <rect className="wk-frame" x={42} y={232} width={62} height={30} rx={6} />
          <text className="wk-field" x={50} y={252}>
            MM/YY
          </text>
          <rect className="wk-frame" x={112} y={232} width={62} height={30} rx={6} />
          <text className="wk-field" x={124} y={252}>
            CVC
          </text>
          <rect className="wk-pay" x={42} y={272} width={132} height={34} rx={8} />
          <text className="wk-pay__text" x={108} y={294}>
            Pay €42.00
          </text>
        </g>
      </g>
      <g data-on="s2">
        <g className="wk-rise">
          <text className="wk-note wk-note--green" x={320} y={208}>
            ← card fields are
          </text>
          <text className="wk-note wk-note--green" x={320} y={228}>
            frames served by Adyen
          </text>
        </g>
      </g>

      {/* s3: callbacks into your page's code. */}
      <g data-on="s3">
        <g className="wk-pop">
          <Chip x={30} y={334} width={156} text="onChange" tone="code" />
        </g>
        <g className="wk-pop">
          <Chip x={30} y={370} width={156} text="beforeSubmit" tone="code" />
        </g>
        <g className="wk-pop">
          <Chip x={22} y={406} width={172} text="onPaymentCompleted" tone="code" />
        </g>
      </g>

      {/* s4: what stays where. */}
      <g data-on="s4">
        <g className="wk-rise">
          <text className="wk-note wk-note--amber" x={108} y={180}>
            public
          </text>
          <Chip x={30} y={192} width={156} text="client key" />
          <Chip x={30} y={234} width={156} text="session" />
        </g>
        <g className="wk-pop">
          <path className="wk-lock" d="M306 198 v-12 a14 14 0 0 1 28 0 v12" />
          <rect className="wk-lock__body" x={294} y={196} width={52} height={42} rx={9} />
        </g>
        <g className="wk-rise">
          <Chip x={242} y={256} width={156} text="API key" tone="ok" />
          <Chip x={242} y={298} width={156} text="HMAC key" tone="ok" />
          <text className="wk-note wk-note--green" x={320} y={358}>
            never leaves
          </text>
          <text className="wk-note wk-note--green" x={320} y={378}>
            your server
          </text>
        </g>
      </g>

      {/* s5: the session. */}
      <Flow
        on="s5 s12"
        y={172}
        from={320}
        to={526}
        label="POST /sessions"
        labelX={424}
        labelY={162}
        kind="request"
        head={head}
      />
      <Flow
        on="s5 s12"
        y={206}
        from={526}
        to={112}
        label="id + sessionData"
        labelX={320}
        labelY={230}
        kind="answer"
        head={head}
      />

      {/* s6: the payment. */}
      <g data-on="s6">
        <g className="wk-pop">
          <rect className="wk-pay" x={42} y={246} width={132} height={32} rx={8} />
          <text className="wk-pay__text" x={108} y={267}>
            Pay €42.00
          </text>
        </g>
      </g>
      <Flow
        on="s6 s12"
        y={262}
        from={176}
        to={526}
        label="encrypted card"
        labelX={380}
        labelY={252}
        kind="request"
        head={head}
      />
      <Flow
        on="s6 s12"
        y={300}
        from={526}
        to={112}
        label="resultCode: Authorised"
        labelX={320}
        labelY={324}
        kind="answer"
        head={head}
      />

      {/* s7: the webhook. */}
      <Flow
        on="s7 s12"
        y={356}
        from={526}
        to={392}
        label="AUTHORISATION"
        labelX={459}
        labelY={346}
        kind="answer"
        head={head}
      />
      <g data-on="s7 s12">
        <g className="wk-pop">
          <Chip x={242} y={340} width={142} text="HMAC ✓" tone="ok" />
        </g>
        <g className="wk-pop">
          <Chip x={242} y={112} width={156} text="Paid ✓" tone="ok" />
        </g>
      </g>
      <Flow
        on="s7 s12"
        y={410}
        from={392}
        to={526}
        label="[accepted]"
        labelX={459}
        labelY={432}
        kind="request"
        head={head}
      />

      {/* s8 to s11: the money, between the shopper's account and yours. */}
      <g data-on="s8 s9 s11">
        <text className="wk-amount" x={320} y={104}>
          €42.00
        </text>
        <text className="wk-end wk-start" x={40} y={186}>
          Shopper's account
        </text>
        <text className="wk-end wk-endx" x={600} y={186}>
          Your account
        </text>
        <rect className="wk-track" x={40} y={200} width={560} height={48} rx={24} />
      </g>
      <g data-on="s8">
        <text className="wk-sub wk-sub--amber" x={320} y={134}>
          Authorised · reserved, not moved
        </text>
      </g>
      <g data-on="s8 s9">
        <rect className="wk-reserved wk-grow" x={40} y={200} width={560} height={48} rx={24} />
        <text className="wk-bar-label wk-bar-label--amber" x={320} y={230}>
          reserved
        </text>
      </g>
      <g data-on="s8">
        <g className="wk-rise">
          <text className="wk-note wk-start" x={40} y={290}>
            ← cancel: released to the shopper
          </text>
          <text className="wk-note wk-endx" x={600} y={318}>
            capture: moved to you →
          </text>
        </g>
      </g>
      <g data-on="s9">
        <text className="wk-sub wk-sub--amber wk-when-waiting" x={320} y={134}>
          Waiting for capture
        </text>
        <text className="wk-sub wk-sub--green wk-when-captured" x={320} y={134}>
          Captured
        </text>
        <rect className="wk-captured" x={40} y={200} width={560} height={48} rx={24} />
        <text className="wk-bar-label wk-bar-label--ink wk-when-captured" x={320} y={230}>
          €42.00 captured
        </text>
        <g className="wk-when-captured">
          <Chip x={232} y={282} width={176} text="CAPTURE ✓" tone="ok" />
        </g>
      </g>

      {/* s10: methods with no separate capture, read from the capability table. */}
      <g data-on="s10">
        <text className="wk-heading" x={320} y={96}>
          Captured when the shopper approves
        </text>
        <text className="wk-sub" x={320} y={124}>
          no separate capture, by design
        </text>
        {props.byDesign.map((name, index) => {
          const x = 64 + (index % 2) * 268;
          const y = 150 + Math.floor(index / 2) * 60;
          return (
            <g key={name} className="wk-pop">
              <rect className="wk-method" x={x} y={y} width={244} height={46} rx={12} />
              <text className="wk-method__name" x={x + 18} y={y + 29}>
                {name}
              </text>
              <rect className="wk-mini" x={x + 150} y={y + 17} width={76} height={12} rx={6} />
              <rect
                className="wk-mini__fill wk-grow"
                x={x + 150}
                y={y + 17}
                width={76}
                height={12}
                rx={6}
              />
            </g>
          );
        })}
        <text className="wk-note" x={320} y={420}>
          nothing to capture, nothing to cancel: refund only
        </text>
      </g>

      {/* s11: a partial capture, the rest released, then a partial refund. */}
      <g data-on="s11">
        <text className="wk-sub" x={320} y={134}>
          Captured in part, then refunded in part
        </text>
        <rect className="wk-released" x={40} y={200} width={560} height={48} rx={24} />
        <rect className="wk-part wk-grow" x={40} y={200} width={373} height={48} rx={24} />
        <rect className="wk-refund wk-grow" x={280} y={200} width={133} height={48} />
        <text className="wk-note wk-note--green wk-start" x={40} y={280}>
          €28.00 captured
        </text>
        <text className="wk-note wk-note--blue" x={346} y={280}>
          €10.00 refunded
        </text>
        <text className="wk-note wk-endx" x={600} y={280}>
          €14.00 released
        </text>
        <g className="wk-pop">
          <Chip x={112} y={318} width={176} text="CAPTURE ✓" tone="ok" />
        </g>
        <g className="wk-pop">
          <Chip x={352} y={318} width={176} text="REFUND ✓" tone="ok" />
        </g>
        <text className="wk-note" x={320} y={396}>
          each request: received now, its webhook later
        </text>
      </g>
    </svg>
  );
}
