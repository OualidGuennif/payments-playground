// In the connect step the sign-in says whom the password is kept from, and nothing else.
// Spec: knowledge/components/agentic-storefront.md
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SignInForm } from "./SignInForm";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const NOTE = "Your password stays on this page: ChatGPT never sees it.";

describe("sign-in form", () => {
  test("for an agent: the password note under the field, no line about the account", () => {
    for (const mode of ["sign-in", "sign-up"] as const) {
      const html = renderToStaticMarkup(
        <SignInForm mode={mode} next="/consent/ar_x" agent="ChatGPT" />,
      );
      expect(text(html)).toContain(NOTE);
      expect(text(html)).not.toContain("to connect an agent");
      expect(text(html)).not.toContain("Your account keeps");
      // The note belongs to the password's label, so a screen reader hears it with the field.
      expect(html).toMatch(
        /type="password"[^>]*\/>(<span[^>]*>[^<]*<\/span>)?<span[^>]*>Your password stays/,
      );
    }
  });

  test("on the store itself: the usual line, no note about an agent", () => {
    const html = renderToStaticMarkup(<SignInForm mode="sign-in" next="/account" />);
    expect(text(html)).toContain("Sign in to see your account or to connect an agent.");
    expect(text(html)).not.toContain("never sees it");
  });
});
