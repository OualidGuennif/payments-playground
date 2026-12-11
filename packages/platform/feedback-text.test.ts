// Spec: knowledge/components/platform-package.md
import { expect, test } from "bun:test";
import {
  checkMessage,
  cleanMessage,
  FEEDBACK_TOPICS,
  isFeedbackTopic,
  messageLength,
  redactMessage,
} from "./feedback-text.ts";

const char = (code: number) => String.fromCodePoint(code);

test("the nine topics are the closed list, and nothing else passes", () => {
  expect(Object.keys(FEEDBACK_TOPICS)).toEqual([
    "general",
    "wiki",
    "styling",
    "sessions",
    "advanced",
    "api-only",
    "pay-by-link",
    "mit",
    "back-office",
  ]);
  expect(isFeedbackTopic("styling")).toBe(true);
  for (const value of ["Styling", "toString", "__proto__", "", 1, null, undefined])
    expect(isFeedbackTopic(value)).toBe(false);
});

test("hidden, reordering and control characters are stripped; lines are kept", () => {
  const hidden = [
    0x0, 0x7, 0x1b, 0x7f, 0x85, 0x61c, 0x200b, 0x200d, 0x200e, 0x202e, 0x2066, 0x2069, 0xfeff,
    0xe0041, 0xe007f,
  ];
  const dirty = `${char(0x202e)}Pay${hidden.map(char).join("")} button\r\nsecond\tline\r`;
  expect(cleanMessage(dirty)).toBe("Pay button\nsecond\tline");
  // A decomposed e and its accent become the one composed character.
  expect(cleanMessage(`e${char(0x301)}t${char(0xe9)}`)).toBe(`${char(0xe9)}t${char(0xe9)}`);
  expect(messageLength("\u{1f600}\u{1f600}")).toBe(2);
});

test("a card number that passes Luhn, a CVC and credentials are replaced", () => {
  expect(redactMessage("card 4111 1111 1111 1111 refused")).toBe(
    "card [card number removed] refused",
  );
  expect(redactMessage("card 5555-5555-5555-4444")).toBe("card [card number removed]");
  // Grouped as a formatted page or a mail pastes it: no-break space, narrow space, en dash, dots.
  expect(redactMessage("card 4111 1111 1111 1111")).toBe("card [card number removed]");
  expect(redactMessage("card 4111 1111 1111 1111")).toBe("card [card number removed]");
  expect(redactMessage("card 5555–5555–5555–4444")).toBe("card [card number removed]");
  expect(redactMessage("card 4111.1111.1111.1111")).toBe("card [card number removed]");
  expect(redactMessage("ref 4111111111111112 stays")).toBe("ref 4111111111111112 stays");
  expect(redactMessage("order 1234567890 stays")).toBe("order 1234567890 stays");
  expect(redactMessage("CVC: 737 and cvv 1234")).toBe("CVC: [removed] and cvv [removed]");
  expect(redactMessage(`key AQE${"x".repeat(40)} here`)).toBe("key [API key removed] here");
  expect(redactMessage(`sk-${"a".repeat(32)}`)).toBe("[API key removed]");
  expect(redactMessage(`ghp_${"A".repeat(36)}`)).toBe("[token removed]");
  expect(redactMessage("Authorization: Basic dXNlcjpwYXNzd29yZA==")).toBe(
    "Authorization: Basic [credential removed]",
  );
});

test("a message is 10 to 4,000 characters once cleaned", () => {
  expect(checkMessage("too short")).toEqual({ error: "Write 10 characters at least." });
  expect(checkMessage(`${char(0x200b).repeat(20)}short`)).toEqual({
    error: "Write 10 characters at least.",
  });
  expect(checkMessage("x".repeat(4001))).toEqual({
    error: "Keep the message under 4000 characters.",
  });
  expect(checkMessage(42)).toEqual({ error: "Write a message." });
  expect(checkMessage("  The drop-in hides the Pay button.  ")).toEqual({
    text: "The drop-in hides the Pay button.",
  });
  expect(checkMessage("x".repeat(4000))).toEqual({ text: "x".repeat(4000) });
});
