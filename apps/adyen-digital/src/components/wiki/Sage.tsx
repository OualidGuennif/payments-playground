// Spec: knowledge/components/adyen-digital.md
// The small drawing in the corner of tip 08 (owner, 2026-11-29): a sage who hovers, as the card
// does. It is an original drawing. The film character whose word order the title borrows belongs
// to Lucasfilm, and no likeness of it is committed to this public repository (ADR-027).

export function Sage() {
  return (
    <svg className="wk-sage" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <path className="wk-sage__air" d="M33 90h7M45 93h7M57 90h7" />
      <path className="wk-sage__skin" d="M37 31 8 22l24 22z" />
      <path className="wk-sage__skin" d="m59 31 29-9-24 22z" />
      <path className="wk-sage__robe" d="M26 79c0-18 8-28 22-28s22 10 22 28c-14 6-30 6-44 0z" />
      <path className="wk-sage__line" d="m40 53 8 13 8-13" />
      <path className="wk-sage__line" d="M33 72c9 5 21 5 30 0" />
      <ellipse className="wk-sage__skin" cx="48" cy="36" rx="15" ry="13" />
      <path className="wk-sage__line" d="M39 36q3.500 3 7 0M50 36q3.500 3 7 0" />
      <path className="wk-sage__line" d="M44 43q4 2.500 8 0" />
      <path className="wk-sage__fine" d="M43 28.500h10M45.500 25.500h5" />
    </svg>
  );
}
