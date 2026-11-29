// Spec: knowledge/components/adyen-digital.md
// A departures board's tile turns through the alphabet, in order, until it shows its letter
// (ADR-028). The run is worked out from the letter alone: no random value, so the server's
// markup and every visit agree.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** The letters a tile shows in turn, ending on its own. A sign that is not a capital stays put. */
export function flapRun(letter: string, turns: number): string[] {
  const at = ALPHABET.indexOf(letter);
  if (at < 0 || letter.length !== 1) return [letter];
  const run: string[] = [];
  for (let back = Math.max(0, Math.floor(turns)); back >= 0; back -= 1) {
    const index = (((at - back) % ALPHABET.length) + ALPHABET.length) % ALPHABET.length;
    run.push(ALPHABET.charAt(index));
  }
  return run;
}
