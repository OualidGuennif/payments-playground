import { test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { assert, assertEquals } from "../testing/assert.ts";
import { checkKnowledge } from "./knowledge-check.ts";

const NOW = new Date("2026-10-09T12:00:00Z");

const CONCEPT = `---
type: Architecture
title: Overview
description: "What the system is."
status: stable
generated:
  by: test
  at: 2026-10-09T00:00:00Z
sources:
  - id: code
    resource: ../../README.md
    title: Readme
---

# Overview
`;

/** A minimal valid repository: AGENTS.md, a CLAUDE.md symlink and one concept. */
function fixture(overrides: Record<string, string | null> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "knowledge-check-"));
  const files: Record<string, string | null> = {
    "AGENTS.md": "# Agents\n\nSee [the bundle](knowledge/index.md).\n",
    "README.md": "# Readme\n",
    "knowledge/index.md":
      '---\nokf_version: "0.2"\n---\n\n# Bundle\n\n- [Architecture](architecture/index.md)\n',
    "knowledge/architecture/index.md": "# Architecture\n\n- [Overview](overview.md)\n",
    "knowledge/architecture/overview.md": CONCEPT,
    ...overrides,
  };
  for (const [path, content] of Object.entries(files)) {
    if (content === null) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  if (!("CLAUDE.md" in overrides)) symlinkSync("AGENTS.md", join(root, "CLAUDE.md"));
  return root;
}

function failures(root: string): string[] {
  try {
    return checkKnowledge(root, NOW).errors;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("a valid bundle passes", () => {
  assertEquals(failures(fixture()), []);
});

test("CLAUDE.md may be the @AGENTS.md pointer but not an independent copy", () => {
  assertEquals(failures(fixture({ "CLAUDE.md": "@AGENTS.md\n" })), []);
  const copy = failures(fixture({ "CLAUDE.md": "# Agents\n" }));
  assert(copy.some((error) => error.includes("CLAUDE.md")));
});

test("an oversized AGENTS.md fails", () => {
  const errors = failures(fixture({ "AGENTS.md": "line\n".repeat(250) }));
  assert(errors.some((error) => error.includes("AGENTS.md has")));
});

test("invalid YAML and missing metadata fail", () => {
  assert(
    failures(
      fixture({ "knowledge/architecture/overview.md": "---\ntitle: [unclosed\n---\n" }),
    ).some((error) => error.includes("invalid YAML")),
  );
  const missing = failures(
    fixture({
      "knowledge/architecture/overview.md": CONCEPT.replace(/description: .*\n/, ""),
    }),
  );
  assert(missing.some((error) => error.includes("missing description")));
});

test("a factual concept without sources fails", () => {
  const errors = failures(
    fixture({
      "knowledge/architecture/overview.md": CONCEPT.replace(/sources:[\s\S]*?title: Readme\n/, ""),
    }),
  );
  assert(errors.some((error) => error.includes("needs sources")));
});

test("a source path that no longer exists fails", () => {
  const errors = failures(
    fixture({
      "knowledge/architecture/overview.md": CONCEPT.replace(
        "resource: ../../README.md",
        "resource: ../../gone.ts",
      ),
    }),
  );
  assert(errors.some((error) => error.includes("gone.ts")));
});

test("a broken internal link fails", () => {
  const errors = failures(
    fixture({
      "knowledge/architecture/overview.md": `${CONCEPT}\nSee [nothing](missing.md).\n`,
    }),
  );
  assert(errors.some((error) => error.includes("broken link -> missing.md")));
});

test("an index that omits a stable concept fails", () => {
  const errors = failures(fixture({ "knowledge/architecture/index.md": "# Architecture\n" }));
  assert(errors.some((error) => error.includes("does not list overview.md")));
});

test("an index row that names another stale_after than its page fails", () => {
  const dated = CONCEPT.replace("status: stable", "status: stable\nstale_after: 2026-12-15");
  const row = (date: string, link = "overview.md") =>
    failures(
      fixture({
        "knowledge/architecture/overview.md": dated,
        "knowledge/architecture/index.md": `# A\n\n| [O](${link}) | stale_after: ${date} |\n`,
      }),
    );
  assertEquals(row("2026-12-15"), []);
  for (const link of ["overview.md", "./overview.md", "overview.md#limits"])
    assertEquals(row("2026-11-09", link), [
      "knowledge/architecture/index.md: says stale_after 2026-11-09 for overview.md, the page says 2026-12-15",
    ]);
});

test("a stable concept past stale_after must say STALE", () => {
  const stale = CONCEPT.replace("status: stable", "status: stable\nstale_after: 2026-10-01");
  assert(
    failures(fixture({ "knowledge/architecture/overview.md": stale })).some((error) =>
      error.includes("stale_after has passed"),
    ),
  );
  for (const banner of ["\n\n> STALE: re-verify.", "\n> STALE: re-verify."]) {
    const marked = stale.replace("# Overview", `# Overview${banner}`);
    assertEquals(failures(fixture({ "knowledge/architecture/overview.md": marked })), []);
  }
});

// Only a banner says that a page is stale: a sentence about the rule once hid an expired page.
for (const [name, text, accepted] of [
  ["a bold banner", "> **STALE since 2026-10-01.** Old evidence.", true],
  ["an instruction", "(rows ran on Hono). Re-verify before 2026-10-01 or mark STALE.", false],
  ["a wrapped line", "Re-verify before 2026-10-01 or mark it\nSTALE.", false],
  ["a wrapped quote", "> Re-verify before 2026-10-01 or mark it\n> STALE.", false],
  ["a banner shown in a code block", "```md\n\n> STALE: an example.\n```", false],
] as const) {
  test(`past stale_after, ${name} ${accepted ? "marks" : "does not mark"} the page STALE`, () => {
    const page = CONCEPT.replace("status: stable", "status: stable\nstale_after: 2026-10-01");
    const errors = failures(
      fixture({ "knowledge/architecture/overview.md": `${page}\n${text}\n` }),
    );
    assertEquals(
      errors.some((error) => error.includes("stale_after has passed")),
      !accepted,
    );
  });
}

test("deprecated needs an existing superseded_by, and scopes are unique", () => {
  const deprecated = CONCEPT.replace("status: stable", "status: deprecated");
  assert(
    failures(fixture({ "knowledge/architecture/overview.md": deprecated })).some((error) =>
      error.includes("superseded_by"),
    ),
  );
  const scoped = CONCEPT.replace("status: stable", "status: stable\nscope: overview");
  const errors = failures(
    fixture({
      "knowledge/architecture/overview.md": scoped,
      "knowledge/architecture/other.md": scoped,
      "knowledge/architecture/index.md": "# A\n\n- [O](overview.md)\n- [P](other.md)\n",
    }),
  );
  assert(errors.some((error) => error.includes('scope "overview"')));
});

test("factory caps: description, component sections, verified and work state", () => {
  const longDescription = CONCEPT.replace(
    /description: .*\n/,
    `description: "${"x".repeat(251)}"\n`,
  );
  assert(
    failures(fixture({ "knowledge/architecture/overview.md": longDescription })).some((error) =>
      error.includes("description over 250 characters"),
    ),
  );

  const component = CONCEPT.replace("type: Architecture", "type: Component");
  assert(
    failures(fixture({ "knowledge/architecture/overview.md": component })).some((error) =>
      error.includes("Component lacks '## Intent'"),
    ),
  );

  const verified = CONCEPT.replace(
    "\n---\n\n# Overview",
    `\nverified:\n  - at: 2026-10-31\n    check: "${"y".repeat(301)}"\n---\n\n# Overview`,
  );
  assert(
    failures(fixture({ "knowledge/architecture/overview.md": verified })).some((error) =>
      error.includes("over 300 characters"),
    ),
  );

  const four = CONCEPT.replace(
    "\n---\n\n# Overview",
    "\nverified:\n" + "  - at: 2026-10-31\n    check: a\n".repeat(4) + "---\n\n# Overview",
  );
  assert(
    failures(fixture({ "knowledge/architecture/overview.md": four })).some((error) =>
      error.includes("4 verified entries"),
    ),
  );

  const fields = [
    "- Owner decision: x",
    "- State: x",
    "- Next: x",
    "- Blocker: none.",
    "- Evidence: x",
  ].join("\n");
  assertEquals(failures(fixture({ "work/current.md": `## A — ACTIVE\n${fields}\n` })), []);
  assert(
    failures(fixture({ "work/current.md": "## A — ACTIVE\n- State: x\n" })).some((error) =>
      error.includes("lacks '- Owner decision:'"),
    ),
  );
  assert(
    failures(fixture({ "work/current.md": `## A — ACTIVE\n${fields}\n${"- x\n".repeat(6)}` })).some(
      (error) => error.includes("over 10 lines"),
    ),
  );
});

test("a git-tracked work/current.md fails with the fix", () => {
  const root = fixture({ "work/current.md": "## A — ACTIVE\n" });
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["add", "-f", "work/current.md"], { cwd: root });
    const errors = checkKnowledge(root, NOW).errors;
    assert(errors.some((error) => error.includes("work/current.md: tracked by git")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a component with interface sources and no Interface section warns, never fails", () => {
  const screen = CONCEPT.replace("type: Architecture", "type: Component")
    .replace("resource: ../../README.md", "resource: ../../screen.tsx")
    .replace("# Overview\n", `# Overview\n\n${COMPONENT_BODY}`);
  const check = (body: string, files: Record<string, string> = {}) => {
    const root = fixture({
      "knowledge/architecture/overview.md": body,
      "screen.tsx": "x\n",
      ...files,
    });
    try {
      return checkKnowledge(root, NOW);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  const warned = check(screen);
  assertEquals(warned.errors, []);
  assert(warned.warnings.some((warning) => warning.includes("without '## Interface'")));
  const described = check(
    screen.replace("## Out of scope", "## Interface\n\nScreens.\n\n## Out of scope"),
  );
  assert(!described.warnings.some((warning) => warning.includes("## Interface")));
  const web = check(
    screen.replace("resource: ../../screen.tsx", "resource: https://example.com/page.html"),
  );
  assert(!web.warnings.some((warning) => warning.includes("## Interface")));
});

const COMPONENT_BODY = [
  "## Intent",
  "## Data sources",
  "## Inputs",
  "## Outputs",
  "## Invariants",
  "## Determinism",
  "## Acceptance checks",
  "## Out of scope",
]
  .map((heading) => `${heading}\n\nText.\n`)
  .join("\n");
