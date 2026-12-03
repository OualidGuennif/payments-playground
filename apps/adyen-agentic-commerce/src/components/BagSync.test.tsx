// The one question a sign-in may ask about the bag: it says what each side holds and names its two
// answers; what each answer does is tested in src/lib/bagSync.test.ts.
// Spec: knowledge/components/account-bag.md
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BagAsk } from "./BagSync";

const draw = (extra: Partial<Parameters<typeof BagAsk>[0]> = {}) =>
  renderToStaticMarkup(
    <BagAsk
      kept={3}
      fresh={1}
      busy={false}
      failed={false}
      onChoice={() => {}}
      onClose={() => {}}
      {...extra}
    />,
  );

describe("the question about two bags", () => {
  test("is a dialog that says what the account kept and what this bag holds", () => {
    const html = draw();
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("You already have a bag");
    expect(html).toContain("Your account kept 3 pieces");
    expect(html).toContain("this bag holds 1 piece.");
  });

  test("offers Keep both first, then Keep only this bag, and nothing else to decide", () => {
    const html = draw();
    const both = html.indexOf(">Keep both<");
    const only = html.indexOf(">Keep only this bag<");
    expect(both).toBeGreaterThan(-1);
    expect(only).toBeGreaterThan(both);
    // The scrim, the close button and the two answers.
    expect(html.match(/<button/g)).toHaveLength(4);
    expect(html).not.toContain('role="alert"');
  });

  test("one piece reads as one piece", () => {
    const html = draw({ kept: 1, fresh: 2 });
    expect(html).toContain("kept 1 piece from");
    expect(html).toContain("holds 2 pieces.");
    expect(html).toContain("the earlier piece go");
  });

  test("while the answer is being saved no second answer can be given", () => {
    const html = draw({ busy: true });
    expect(html.match(/disabled=""/g)).toHaveLength(3);
  });

  test("an answer that was not saved says so and says nothing was lost", () => {
    const html = draw({ failed: true });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Your bags are unchanged");
  });
});
