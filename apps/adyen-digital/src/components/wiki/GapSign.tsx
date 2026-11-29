// Spec: knowledge/components/adyen-digital.md
// The small drawing in the corner of tip 04 (owner, 2026-11-29): a comic caption that says "Mind
// the gap" over a platform's edge and a train, since the tip's title borrows the announcement.
// It is an original drawing. The ring and bar of the picture the owner sent is Transport for
// London's registered mark, and no copy of it is committed to this public repository (ADR-027).

export function GapSign() {
  return (
    <svg className="wk-gap" viewBox="0 0 132 100" aria-hidden="true" focusable="false">
      <path className="wk-gap__air" d="M71 74v6M71 86v6" />
      <path className="wk-gap__platform" d="M2 66h62v32H2z" />
      <path className="wk-gap__edge" d="M40 62h24v7H40z" />
      <path className="wk-gap__train" d="M130 98V38H86q-8 0-8 8v52z" />
      <path d="M96 98V58q0-4 4-4h16q4 0 4 4v40" />
      <path d="M102 60h12v12h-12z" />
      <path d="M60 32q11 6 11 26m-5-8 5 9 5-9" />
      <g transform="rotate(-4 51 16)">
        <path className="wk-gap__caption" d="M3 3h96v26H3z" />
        <text className="wk-gap__words" x="51" y="20" textAnchor="middle">
          MIND THE GAP
        </text>
      </g>
    </svg>
  );
}
