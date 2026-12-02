/**
 * The runbook that ships with the `graph.yml` workflow template
 * (S-217, issue #365; FR-31, FR-49a, DF-01).
 *
 * Test-plan cases: TC-217-20 (name, topics, index row, docs-structure
 * clean) and TC-217-30 (the docs-structure check can fail on a badly named
 * runbook, so TC-217-20's "no failure" means something). The five-heading
 * and frontmatter contract is enforced for every runbook by
 * test/unit/runbook-set.test.ts.
 */

import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { checkDocsStructure } from "../../core/checks/docs-structure.js";

const ROOT = resolve(import.meta.dirname, "../..");
const SLUG = "runbook-refresh-dependency-graph";
const RUNBOOK = join(ROOT, "docs/runbooks", `${SLUG}.md`);

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runbook(): string {
  return readFileSync(RUNBOOK, "utf-8");
}

describe(`${SLUG} — TC-217-20`, () => {
  it("names the workflow template and the fixture CI job in `related`", () => {
    const front = runbook().split("\n---\n")[0];
    expect(front).toContain('"templates/workflows/graph.yml"');
    expect(front).toContain('"templates/repo-knowledge/graphifyignore"');
    expect(front).toContain('".github/workflows/graph-template.yml"');
  });

  const TOPICS: ReadonlyArray<[string, RegExp]> = [
    ["raising the pin", /graphifyy\[sql\]==0\.9\.120/],
    ["raising the pin (procedure)", /rais(e|ing) the pin/i],
    ["editing .graphifyignore", /edit(ing)? `?\.graphifyignore`?/i],
    ["a graph over 15 MiB", /15 MiB/],
    ["a failed run", /failed run/i],
    ["the Actions PR setting", /Allow GitHub Actions to create and approve pull requests/],
    ["CI on bot PRs", /GITHUB_TOKEN[^.]*(do not|does not|never) trigger/i],
    ["the RF-08 default-branch rule", /default branch only|only from the default branch/i],
    ["the stale-PR close", /clos(e|es) (the|an|that) (open|stale|outdated)[^.]*PR/i],
  ];
  for (const [label, pattern] of TOPICS) {
    it(`covers ${label}`, () => {
      // Prose is wrapped by prettier; match across line breaks.
      expect(runbook().replace(/\s+/g, " ")).toMatch(pattern);
    });
  }

  it("is listed in the runbook index", () => {
    const index = readFileSync(join(ROOT, "docs/runbooks/README.md"), "utf-8");
    expect(index).toContain(`](${SLUG}.md)`);
  });

  it("passes the shipped docs-structure check", () => {
    const failures = checkDocsStructure(ROOT).failures.filter((f) => f.path.includes(SLUG));
    expect(failures).toEqual([]);
  });
});

describe("docs-structure rejects a misnamed graph runbook — TC-217-30", () => {
  it("fails, naming the file, when the runbook is called graph-workflow.md", () => {
    const tmp = mkdtempSync(join(tmpdir(), "graph-runbook-"));
    scratch.push(tmp);
    cpSync(join(ROOT, "docs"), join(tmp, "docs"), { recursive: true });
    renameSync(
      join(tmp, "docs/runbooks", `${SLUG}.md`),
      join(tmp, "docs/runbooks/graph-workflow.md"),
    );
    const failures = checkDocsStructure(tmp).failures;
    expect(failures.some((f) => f.path.includes("graph-workflow.md"))).toBe(true);
  });
});

describe("consumer runbook template — same procedure as the dev-tasks runbook (DF-01, D-12)", () => {
  const TEMPLATE = join(ROOT, "templates/repo-knowledge", `${SLUG}.md`);
  const HEADINGS = [
    "## Preconditions",
    "## Steps",
    "## Verification",
    "## Rollback",
    "## Escalation",
  ];

  function sectionOf(content: string, heading: string): string {
    const start = content.indexOf(`\n${heading}\n`);
    if (start === -1) return "";
    const rest = content.slice(start + heading.length + 2);
    const next = rest.search(/\n## /);
    return (next === -1 ? rest : rest.slice(0, next)).trim();
  }

  it("ships in the package under templates/repo-knowledge/ with the same name", () => {
    expect(readFileSync(TEMPLATE, "utf-8")).toMatch(new RegExp(`^---\\nname: ${SLUG}\\n`));
  });

  it("names the consumer's own paths in `related`", () => {
    const front = readFileSync(TEMPLATE, "utf-8").split("\n---\n")[0];
    expect(front).toContain('".github/workflows/graph.yml"');
    expect(front).toContain('".graphifyignore"');
    expect(front).not.toContain("templates/");
  });

  for (const heading of HEADINGS) {
    it(`the dev-tasks runbook's '${heading}' starts with the template's, word for word`, () => {
      const template = sectionOf(readFileSync(TEMPLATE, "utf-8"), heading);
      expect(template.length, `template lacks '${heading}'`).toBeGreaterThan(20);
      expect(sectionOf(runbook(), heading).startsWith(template)).toBe(true);
    });
  }
});
