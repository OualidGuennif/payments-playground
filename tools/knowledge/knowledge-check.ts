/**
 * Offline validator for the knowledge/ bundle (Open Knowledge Format v0.2) and
 * the root agent instructions. No network, no credentials.
 *
 *   bun run knowledge:check
 *   bun tools/knowledge/knowledge-check.ts --root <dir>   (tests)
 *
 * Exit 0 when every required check passes (warnings may print), 1 otherwise.
 */
import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

// Bun.YAML keeps dates as strings; every date field below goes through `new Date(String(...))`.
const parseYaml = (text: string): unknown => Bun.YAML.parse(text);
const readText = (path: string): string => readFileSync(path, "utf8");

const VALID_STATUS = new Set(["draft", "stable", "deprecated"]);
// Concepts that make factual or normative claims must say where they come from.
const SOURCED_TYPES = new Set([
  "Architecture",
  "Component",
  "Decision",
  "Policy",
  "Runbook",
  "Current State",
]);
const AGENTS_MAX_LINES = 120;
const AGENTS_MAX_BYTES = 20 * 1024;
// A quote that opens with STALE, after a blank line or the title: the word in a sentence ("or mark
// STALE") hid an expired page.
const STALE_BANNER = /(?:^|\n\n|(?:^|\n)#{1,6} [^\n]*\n)> (?:\*\*)?STALE\b/;
const CODE_BLOCK = /```[\s\S]*?```/g;
const DESCRIPTION_MAX = 250;
const BODY_MAX_LINES = 600;
const VERIFIED_MAX = 3;
const VERIFIED_TEXT_MAX = 300;
const COMPONENT_SECTIONS = [
  "## Intent",
  "## Data sources",
  "## Inputs",
  "## Outputs",
  "## Invariants",
  "## Determinism",
  "## Acceptance checks",
  "## Out of scope",
];
// The suffixes of files that draw a screen: the same list as INTERFACE_SUFFIXES in
// .claude/hooks/project_files.py, which the Stop reminder reads.
const INTERFACE_SUFFIXES = [".tsx", ".jsx", ".vue", ".svelte", ".css", ".scss", ".html"];
const WORK_MAX_LINES = 150;
const WORK_ENTRY_MAX_LINES = 10;
const WORK_FIELDS = ["Owner decision", "State", "Next", "Blocker", "Evidence"];

export interface Report {
  errors: string[];
  warnings: string[];
}

interface Concept {
  path: string;
  meta: Record<string, unknown>;
  body: string;
}

function splitFrontmatter(text: string): { meta?: Record<string, unknown>; body: string } {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) return { body: text };
  const meta = parseYaml(match[1]);
  return {
    meta: meta && typeof meta === "object" ? (meta as Record<string, unknown>) : undefined,
    body: text.slice(match[0].length),
  };
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (entry.isFile() && entry.name.endsWith(".md")) files.push(path);
  }
  return files.sort();
}

function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

/** Relative Markdown links only: URLs, mailto and pure anchors are not files. */
function internalLinks(markdown: string): string[] {
  const withoutCode = markdown.replace(CODE_BLOCK, "").replace(/`[^`\n]*`/g, "");
  return [...withoutCode.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)]
    .map((match) => match[1])
    .filter((target) => !/^(?:[a-z]+:|#)/i.test(target))
    .map((target) => decodeURIComponent(target.split("#")[0]))
    .filter(Boolean);
}

function checkLinks(file: string, text: string, root: string, report: Report) {
  for (const target of internalLinks(text)) {
    if (!exists(resolve(dirname(file), target))) {
      report.errors.push(`${relative(root, file)}: broken link -> ${target}`);
    }
  }
}

function checkAgentsFiles(root: string, report: Report) {
  const agents = join(root, "AGENTS.md");
  if (!exists(agents)) {
    report.errors.push("AGENTS.md is missing");
    return;
  }
  const text = readText(agents);
  const lines = text.split("\n").length;
  if (lines > AGENTS_MAX_LINES) {
    report.errors.push(`AGENTS.md has ${lines} lines (max ${AGENTS_MAX_LINES})`);
  }
  if (new TextEncoder().encode(text).length > AGENTS_MAX_BYTES) {
    report.errors.push(`AGENTS.md exceeds ${AGENTS_MAX_BYTES} bytes`);
  }
  checkLinks(agents, text, root, report);

  const claude = join(root, "CLAUDE.md");
  let info: ReturnType<typeof lstatSync>;
  try {
    info = lstatSync(claude);
  } catch {
    report.errors.push("CLAUDE.md is missing (symlink it to AGENTS.md)");
    return;
  }
  if (info.isSymbolicLink()) {
    if (resolve(root, readlinkSync(claude)) !== resolve(agents)) {
      report.errors.push("CLAUDE.md is a symlink but not to AGENTS.md");
    }
  } else if (readText(claude).trim() !== "@AGENTS.md") {
    report.errors.push("CLAUDE.md must be a symlink to AGENTS.md or the line @AGENTS.md");
  }
}

function readConcept(path: string, root: string, report: Report): Concept | undefined {
  let split: ReturnType<typeof splitFrontmatter>;
  try {
    split = splitFrontmatter(readText(path));
  } catch (error) {
    report.errors.push(`${relative(root, path)}: invalid YAML frontmatter (${error})`);
    return undefined;
  }
  if (!split.meta) {
    report.errors.push(`${relative(root, path)}: missing YAML frontmatter`);
    return undefined;
  }
  return { path, meta: split.meta, body: split.body };
}

function checkConcept(concept: Concept, root: string, report: Report, now: Date) {
  const where = relative(root, concept.path);
  const { meta } = concept;
  for (const field of ["type", "title", "description", "status"]) {
    if (typeof meta[field] !== "string" || !(meta[field] as string).trim()) {
      report.errors.push(`${where}: missing ${field}`);
    }
  }
  const generated = meta.generated as Record<string, unknown> | undefined;
  if (!generated?.by || !generated?.at) {
    report.errors.push(`${where}: generated.by and generated.at are required`);
  }
  if (typeof meta.status === "string" && !VALID_STATUS.has(meta.status)) {
    report.errors.push(`${where}: status must be draft, stable or deprecated`);
  }
  if (typeof meta.description === "string" && meta.description.length > DESCRIPTION_MAX) {
    report.errors.push(`${where}: description over ${DESCRIPTION_MAX} characters`);
  }
  const bodyLines = concept.body.split("\n").length;
  if (bodyLines > BODY_MAX_LINES) {
    report.errors.push(
      `${where}: body over ${BODY_MAX_LINES} lines by ${bodyLines - BODY_MAX_LINES}; split it along its headings`,
    );
  }
  const verified = Array.isArray(meta.verified) ? (meta.verified as Record<string, unknown>[]) : [];
  if (verified.length > VERIFIED_MAX) {
    report.errors.push(`${where}: ${verified.length} verified entries (max ${VERIFIED_MAX})`);
  }
  for (const entry of verified) {
    const text = String(entry.what ?? entry.check ?? "");
    if (text.length > VERIFIED_TEXT_MAX) {
      report.errors.push(`${where}: a verified entry is over ${VERIFIED_TEXT_MAX} characters`);
    }
  }
  if (meta.type === "Component" && !concept.path.endsWith("/_template.md")) {
    for (const section of COMPONENT_SECTIONS) {
      if (!concept.body.includes(section)) {
        report.errors.push(`${where}: Component lacks '${section}'`);
      }
    }
  }
  const sources = Array.isArray(meta.sources) ? (meta.sources as Record<string, unknown>[]) : [];
  const isComponent = meta.type === "Component" && !concept.path.endsWith("/_template.md");
  if (isComponent && !concept.body.includes("## Interface")) {
    // A component that draws screens says how they are reached and left; advice, so no project is
    // blocked. A web page cited as a source can end in .html and draws no screen of this project.
    const screens = sources
      .map((source) => String(source.resource ?? ""))
      .filter((resource) => !resource.includes("://"))
      .filter((resource) => INTERFACE_SUFFIXES.some((suffix) => resource.endsWith(suffix)));
    if (screens.length > 0) {
      report.warnings.push(
        `${where}: lists interface files in sources without '## Interface' (screens, navigation, states; knowledge/policies/specs-first.md)`,
      );
    }
  }
  if (SOURCED_TYPES.has(String(meta.type)) && sources.length === 0) {
    report.errors.push(`${where}: a ${meta.type} concept needs sources`);
  }
  for (const source of sources) {
    const resource = String(source.resource ?? "");
    if (!resource) {
      report.errors.push(`${where}: a source has no resource`);
    } else if (
      !/^[a-z][a-z0-9+.-]*:/i.test(resource) &&
      !exists(resolve(dirname(concept.path), resource.split("#")[0]))
    ) {
      report.errors.push(`${where}: source path no longer exists -> ${resource}`);
    }
  }
  if (meta.status === "deprecated") {
    const target = String(meta.superseded_by ?? "");
    if (!target || !exists(resolve(dirname(concept.path), target))) {
      report.errors.push(`${where}: deprecated without an existing superseded_by`);
    }
  }
  if (meta.stale_after) {
    const staleAfter = new Date(String(meta.stale_after));
    if (Number.isNaN(staleAfter.getTime())) {
      report.errors.push(`${where}: stale_after is not a date`);
    } else if (staleAfter <= now) {
      // A banner shown in a code block is an example; its lines still count in the first twelve.
      const shown = concept.body.replace(CODE_BLOCK, (block) => block.replace(/[^\n]+/g, "code"));
      const head = shown.split("\n").slice(0, 12).join("\n");
      if (meta.status === "stable" && !STALE_BANNER.test(head)) {
        report.errors.push(
          `${where}: stale_after has passed; re-verify it or open it with a "> STALE: ..." banner`,
        );
      }
    } else if (staleAfter.getTime() - now.getTime() < 14 * 86_400_000) {
      report.warnings.push(`${where}: stale_after is within 14 days`);
    }
  }
  checkLinks(concept.path, concept.body, root, report);
}

function checkIndexes(files: string[], concepts: Concept[], root: string, report: Report) {
  for (const index of files.filter((file) => file.endsWith("/index.md"))) {
    const dir = dirname(index);
    const text = readText(index);
    checkLinks(index, text, root, report);
    const linked = new Set(internalLinks(text).map((target) => resolve(dir, target)));
    for (const concept of concepts) {
      if (dirname(concept.path) !== dir || concept.meta.status !== "stable") continue;
      if (!linked.has(resolve(concept.path))) {
        report.errors.push(
          `${relative(root, index)}: does not list ${relative(dir, concept.path)}`,
        );
      }
      const name = relative(dir, concept.path);
      const date = String(concept.meta.stale_after ?? "none").slice(0, 10);
      const namesIt = (line: string) =>
        internalLinks(line).some((target) => resolve(dir, target) === resolve(concept.path));
      for (const line of text.split("\n").filter(namesIt)) {
        const named = line.match(/stale_after: (\d{4}-\d{2}-\d{2})/)?.[1];
        if (named && named !== date) {
          report.errors.push(
            `${relative(root, index)}: says stale_after ${named} for ${name}, the page says ${date}`,
          );
        }
      }
    }
  }
}

function gitActive(root: string): boolean {
  const result = spawnSync("git", ["rev-parse", "--is-inside-work-tree", "--show-prefix"], {
    cwd: root,
    encoding: "utf8",
  });
  const lines = (result.stdout ?? "").split("\n");
  return result.status === 0 && lines[0] === "true" && lines[1] === "";
}

function checkWork(root: string, report: Report) {
  const path = join(root, "work/current.md");
  if (gitActive(root)) {
    const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "work/current.md"], {
      cwd: root,
      stdio: "ignore",
    });
    if (tracked.status === 0) {
      report.errors.push(
        "work/current.md: tracked by git, but task state stays on each machine; list it in .gitignore, then run git rm --cached work/current.md (your copy stays)",
      );
    }
  }
  if (!exists(path)) return;
  const text = readText(path);
  if (text.split("\n").length - 1 > WORK_MAX_LINES) {
    report.errors.push(`work/current.md: over ${WORK_MAX_LINES} lines; delete finished tasks`);
  }
  for (const entry of text.split(/^## /m).slice(1)) {
    const title = entry.split("\n")[0];
    if (entry.trim().split("\n").length > WORK_ENTRY_MAX_LINES) {
      report.errors.push(`work/current.md: '${title}' over ${WORK_ENTRY_MAX_LINES} lines`);
    }
    for (const field of WORK_FIELDS) {
      if (!entry.includes(`- ${field}:`)) {
        report.errors.push(`work/current.md: '${title}' lacks '- ${field}:'`);
      }
    }
  }
}

export function checkKnowledge(root: string, now = new Date()): Report {
  const report: Report = { errors: [], warnings: [] };
  checkAgentsFiles(root, report);
  const bundle = join(root, "knowledge");
  if (!exists(join(bundle, "index.md"))) {
    report.errors.push("knowledge/index.md is missing");
    return report;
  }
  const rootIndex = splitFrontmatter(readText(join(bundle, "index.md")));
  if (String(rootIndex.meta?.okf_version ?? "") !== "0.2") {
    report.errors.push('knowledge/index.md must declare okf_version: "0.2"');
  }
  const files = walk(bundle);
  const concepts = files
    .filter((file) => !file.endsWith("/index.md"))
    .map((file) => readConcept(file, root, report))
    .filter((concept): concept is Concept => Boolean(concept));
  for (const concept of concepts) checkConcept(concept, root, report, now);
  checkIndexes(files, concepts, root, report);
  checkWork(root, report);

  const scopes = new Map<string, string>();
  for (const concept of concepts) {
    const scope = concept.meta.scope;
    if (typeof scope !== "string" || concept.meta.status !== "stable") continue;
    const other = scopes.get(scope);
    if (other) {
      report.errors.push(`two stable concepts claim scope "${scope}": ${other}, ${concept.path}`);
    }
    scopes.set(scope, concept.path);
  }
  for (const file of ["README.md"]) {
    const path = join(root, file);
    if (exists(path)) checkLinks(path, readText(path), root, report);
  }
  return report;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const rootFlag = args.indexOf("--root");
  const root =
    rootFlag >= 0
      ? resolve(args[rootFlag + 1])
      : resolve(dirname(new URL(import.meta.url).pathname), "../..");
  const { errors, warnings } = checkKnowledge(root);
  for (const warning of warnings) console.warn(`WARN ${warning}`);
  for (const error of errors) console.error(`FAIL ${error}`);
  console.log(
    errors.length ? `knowledge-check: ${errors.length} failure(s)` : "knowledge-check: ok",
  );
  process.exit(errors.length ? 1 : 0);
}
