/**
 * `technical-writer` owns field guides and the dependency-graph workflow, and
 * the registries list the `repo-knowledge` skill (S-218, issue #366;
 * TC-218-01 through TC-218-06 and TC-218-08).
 *
 * The responsibility section is shared policy language: it MUST read the
 * same on all three platform definitions, so the test compares the section
 * body byte for byte rather than looking for individual strings.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");

function read(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

const AGENT_VARIANTS = [
  ".claude/agents/technical-writer.md",
  ".github/agents/technical-writer.agent.md",
  ".kiro/agents/technical-writer.md",
] as const;

const SECTION_HEADING = "## Field Guides and Dependency Graph (repo-knowledge)";

/** Body of the responsibility section, up to the next level-2 heading. */
function section(content: string): string | undefined {
  const start = content.indexOf(`${SECTION_HEADING}\n`);
  if (start === -1) return undefined;
  const rest = content.slice(start + SECTION_HEADING.length + 1);
  const end = rest.search(/^## /m);
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

/** Consumer cell of the `repo-knowledge` row in a registry table. */
function registryConsumer(content: string): string | undefined {
  const row = content.split("\n").find((line) => /^\|\s*`?repo-knowledge`?\s*\|/.test(line.trim()));
  if (!row) return undefined;
  const cells = row
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
  return cells[cells.length - 1];
}

describe("technical-writer owns field guides (TC-218-01, TC-218-02)", () => {
  for (const file of AGENT_VARIANTS) {
    it(`${file} names field-guide creation, refresh and the graph workflow, referencing repo-knowledge`, () => {
      const body = section(read(file));
      expect(body, `${file} is missing "${SECTION_HEADING}"`).toBeDefined();
      expect(body).toContain("`repo-knowledge`");
      expect(body).toMatch(/Create a field guide/);
      expect(body).toMatch(/Refresh a field guide/);
      expect(body).toMatch(/Install the graph workflow/);
      expect(body).toContain("`docs/field-guide/`");
      expect(body).toContain("graph.yml");
      expect(body).toMatch(/draft PR/);
    });
  }

  it("the Kiro technical-writer loads the Kiro skills, so repo-knowledge is reachable", () => {
    const content = read(".kiro/agents/technical-writer.md");
    const frontmatter = content.split("\n---")[0];
    expect(frontmatter).toContain("skill://.kiro/skills/**/SKILL.md");
  });

  it("the responsibility section is identical on all three platforms", () => {
    const [first, ...rest] = AGENT_VARIANTS.map((file) => section(read(file)));
    for (const other of rest) expect(other).toBe(first);
  });
});

describe("registries list repo-knowledge (TC-218-03, TC-218-04, TC-218-05)", () => {
  for (const file of ["AGENTS.md", "AGENTS.md.template", "README.md"]) {
    it(`${file} lists repo-knowledge with technical-writer as its only consumer`, () => {
      const consumer = registryConsumer(read(file));
      expect(consumer, `${file} has no repo-knowledge row`).toBeDefined();
      expect(consumer?.replace(/`/g, "")).toBe("technical-writer");
    });
  }

  for (const file of ["CLAUDE.md", "CLAUDE.md.template"]) {
    it(`${file} mentions repo-knowledge in its skills list`, () => {
      const line = read(file)
        .split("\n")
        .find((l) => l.startsWith("Activity skills:"));
      expect(line).toBeDefined();
      expect(line).toContain("`repo-knowledge`");
    });
  }

  it("deploy-ops is not widened to graph work (D-12)", () => {
    for (const file of ["AGENTS.md", "AGENTS.md.template", "README.md"]) {
      const row = read(file)
        .split("\n")
        .find((line) => /^\|\s*`?deploy-ops`?\s*\|/.test(line.trim()));
      expect(row).toBeDefined();
      expect(row).not.toMatch(/graph/i);
    }
  });
});

describe("CHANGELOG names the repo-knowledge delivery (TC-218-06)", () => {
  // The entry is found by its lines, not by its release heading: it was
  // written under [Unreleased] and moved under [0.19.0] at that release.
  it("has entries naming the skill, the templates and graph.yml", () => {
    const entry = read("CHANGELOG.md")
      .split("\n")
      .filter((line) => line.startsWith("- ") && /\(#36[456](, #36[456])*\)$/.test(line))
      .join("\n");
    expect(entry).toContain("repo-knowledge");
    expect(entry).toContain("templates/repo-knowledge/");
    expect(entry).toContain("graph.yml");
    expect(entry).toContain("technical-writer");
  });
});

describe("terminology (TC-218-08, advisory)", () => {
  const FORBIDDEN = [
    "doc snapshot",
    "synced doc",
    "wiki",
    "handbook",
    "portal docs",
    "knowledge graph",
    "code map",
  ];
  it("the responsibility section uses no D-16 forbidden synonyms", () => {
    const body = (section(read(AGENT_VARIANTS[0])) ?? "").toLowerCase();
    for (const term of FORBIDDEN) expect(body).not.toContain(term);
  });
});
