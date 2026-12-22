/**
 * S-007 (#378): the reworded merge rule (D-21, PRD FR-34) and where it lives
 * (D-56, specification §15.2). Test plan cases PT-1 to PT-7 and CT-16.
 *
 * The expected paragraph is copied from PRD FR-34 into this file. It is never
 * read from one of the files it checks, so an edit to every copy at once still
 * fails here.
 *
 * Matching collapses runs of whitespace to one space, because Markdown prose
 * is not wrapped by Prettier but a hand edit may wrap it.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");

/** PRD FR-34, verbatim (D-21). */
const D21 =
  "No session may merge into the default branch. The user merges every pull request, with one exception: the merge gate may merge a pull request through a door the user has set to `on`, when that pull request meets every condition of that door. A session may ask the gate; it never merges, and it never changes the gate's rules or mode.";

/** The files that carry the paragraph (specification §15.2, D-56). */
const RULE_FILES = [
  "CLAUDE.md",
  "CLAUDE.md.template",
  "AGENTS.md",
  "AGENTS.md.template",
  "docs/tech.md",
  "docs/system-overview.md",
  "docs/workflow-chains.md",
  "docs/product.md",
  ".kiro/steering/git-guard-notice.md",
] as const;

/** The forms the paragraph replaces (PT-2; A-21 for the push half). */
const OLD_FORMS = [
  "No agent may merge into `main`",
  "never self-merge into `main`",
  "agents never merge into `main`",
  "no agent self-merges",
  "No agent may push or merge into the default branch",
];

const THREE_PLATFORMS = {
  githubOps: [
    ".claude/agents/github-ops.md",
    ".github/agents/github-ops.agent.md",
    ".kiro/agents/github-ops.md",
  ],
  planner: [
    ".claude/commands/planner.md",
    ".github/agents/planner.agent.md",
    ".kiro/agents/planner.md",
  ],
} as const;

/** Files outside the D-21 list that carried old merge wording (D-83). */
const OLD_WORDING_FILES = [
  ".claude/commands/github-ops.md",
  ".claude/skills/activity-init/SKILL.md",
  ".github/skills/activity-init/SKILL.md",
  ".kiro/skills/activity-init/SKILL.md",
  "docs/product.md",
  // D-84: the github-ops agent files, whose rule 7 now carries the exception.
  ".claude/agents/github-ops.md",
  ".github/agents/github-ops.agent.md",
  ".kiro/agents/github-ops.md",
] as const;

function read(path: string): string {
  return readFileSync(resolve(ROOT, path), "utf8");
}

function squash(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** Does `text` carry the paragraph, whitespace-normalised? */
function carriesRule(text: string): boolean {
  return squash(text).includes(squash(D21));
}

/** The line holding the paragraph's first sentence, for template parity. */
function ruleLine(text: string): string {
  const line = text
    .split("\n")
    .find((l) => l.includes("No session may merge into the default branch."));
  return squash(line ?? "");
}

describe("D-21 merge rule parity (S-007)", () => {
  // PT-1, S-007/AC-1, PRD AC-18
  it.each(RULE_FILES)("%s carries the D-21 paragraph verbatim", (path) => {
    expect(carriesRule(read(path)), `${path} lacks the D-21 paragraph`).toBe(true);
  });

  // PT-2, S-007/AC-1 "replacing the old rule there"
  it.each(RULE_FILES)("%s no longer states the old merge rule", (path) => {
    const text = squash(read(path));
    for (const old of OLD_FORMS) {
      expect(text, `${path} still says "${old}"`).not.toContain(old);
    }
  });

  // PT-3, S-007/AC-2: the matcher fails when one copy differs.
  it("the matcher rejects a changed word, a dropped sentence, or may→must", () => {
    expect(carriesRule(`Intro.\n\n${D21}\n`)).toBe(true);
    expect(carriesRule(D21.replace("No session may merge", "No\n  session   may merge"))).toBe(
      true,
    );
    expect(carriesRule(D21.replace("every condition", "any condition"))).toBe(false);
    expect(
      carriesRule(
        D21.replace(
          " A session may ask the gate; it never merges, and it never changes the gate's rules or mode.",
          "",
        ),
      ),
    ).toBe(false);
    expect(carriesRule(D21.replace("the merge gate may merge", "the merge gate must merge"))).toBe(
      false,
    );
  });

  // PT-6: the root docs and their templates hold the same paragraph line.
  it("CLAUDE.md and AGENTS.md match their templates on the rule line", () => {
    expect(ruleLine(read("CLAUDE.md.template"))).toBe(ruleLine(read("CLAUDE.md")));
    expect(ruleLine(read("AGENTS.md.template"))).toBe(ruleLine(read("AGENTS.md")));
    expect(ruleLine(read("CLAUDE.md"))).not.toBe("");
  });

  // S-007/AC-1: the Kiro notice keeps its push rule (D-56).
  it("the Kiro steering notice keeps its push rule", () => {
    const notice = read(".kiro/steering/git-guard-notice.md");
    expect(notice).toMatch(/No agent may push into the default branch/);
  });

  // S-007/AC-3, D-56: the github-ops chore line on three platforms.
  it.each(THREE_PLATFORMS.githubOps)(
    "%s chore line names the merge gate door set to on",
    (path) => {
      const line = read(path)
        .split("\n")
        .find((l) => l.startsWith("- Chore PRs"));
      expect(line, `${path}: no chore line`).toBeDefined();
      expect(line).toContain(
        "only the user may merge them, or the merge gate through a door the user has set to `on`",
      );
    },
  );

  // PT-4, S-007/AC-3: the statements about a specific pull request stay.
  it.each(THREE_PLATFORMS.githubOps)("%s keeps its integration-PR and refusal lines", (path) => {
    const text = read(path);
    expect(text).toContain(
      "- Integration PRs **MUST** merge into `main` by merge commit, and only the user may merge them.",
    );
    expect(text).toContain(
      "`github-ops` **MUST** refuse and remind the caller that user approval is required.",
    );
  });

  it.each(THREE_PLATFORMS.planner)("%s keeps the planner's user-only merge line", (path) => {
    expect(read(path)).toContain("only the user may approve and merge into `main`");
  });

  // PT-5, S-007/AC-4 (D-57 supersedes "git-guard is unchanged").
  it.each(["AGENTS.md", "AGENTS.md.template", "README.md"])(
    "%s describes the gate and the raw API block",
    (path) => {
      const text = read(path);
      const para = text
        .split(/\n\s*\n/)
        .find((p) => p.includes("dev-tasks merge-gate") && p.includes("gh api"));
      expect(para, `${path}: no paragraph naming the gate and the raw API block`).toBeDefined();
      expect(para).toMatch(/git-guard/);
      expect(para).toMatch(/pulls\/<n>\/merge/);
      expect(para).toMatch(/mergePullRequest/);
    },
  );

  it("the AGENTS.md paragraph sits under § Hooks", () => {
    for (const path of ["AGENTS.md", "AGENTS.md.template"]) {
      const text = read(path);
      const hooks = text.slice(
        text.indexOf("## Hooks"),
        text.indexOf("## General Agent Guidelines"),
      );
      expect(hooks, path).toContain("dev-tasks merge-gate");
    }
  });

  // D-83 (S-007 audit F-6): old merge wording outside the D-21 file list.
  it.each(OLD_WORDING_FILES)("%s carries no unqualified 'no agent merges' sentence", (path) => {
    const text = squash(read(path));
    expect(text, `${path} still says no agent merges`).not.toMatch(/no agent (may )?merges?\b/i);
    expect(text, `${path} still says merges need user approval`).not.toMatch(
      /merges? into `main` without user approval/i,
    );
  });

  // D-84 (S-007 re-audit R4-2): rule 7 and the authority table carry the
  // gate exception, like the chore line in the same file.
  it.each(THREE_PLATFORMS.githubOps)(
    "%s rule 7 and the authority table name the merge gate's door",
    (path) => {
      const lines = read(path).split("\n");
      const rule = lines.find((l) => l.startsWith("7. **No merging into `main`"));
      expect(rule, `${path}: no rule 7`).toBeDefined();
      expect(rule).toContain(
        "Only the user may approve and merge, or the merge gate may merge through a door the user has set to `on`.",
      );
      const row = lines.find((l) => l.startsWith("| Default branch (`main`)"));
      expect(row, `${path}: no authority-table row`).toBeDefined();
      expect(row).toMatch(
        /\*\*User\*\* merges, or the merge gate through a door the user has set to `on` +\|$/,
      );
    },
  );

  it("the D-83 matcher rejects the old sentences", () => {
    const re = /no agent (may )?merges?\b/i;
    expect(re.test('the actual gate for "no agent merges into the default branch."')).toBe(true);
    expect(re.test("no agent merges into `main` without user approval")).toBe(true);
    expect(re.test("No session may merge into the default branch.")).toBe(false);
  });

  it("docs/product.md names the doors the user sets to on where humans stay accountable", () => {
    const line = read("docs/product.md")
      .split("\n")
      .find((l) => l.includes("Humans remain accountable"));
    expect(line, "docs/product.md: no accountability line").toBeDefined();
    expect(line).toContain("`on`");
  });

  // PT-7, S-001/AC-6: the rules file is consumer-owned, the directory is not.
  it("bundle-manifest lists .dev-tasks/merge-gate.json as consumer-owned, not .dev-tasks/", () => {
    const manifest = JSON.parse(read("bundle-manifest.json")) as { consumer_owned_paths: string[] };
    expect(manifest.consumer_owned_paths).toContain(".dev-tasks/merge-gate.json");
    expect(manifest.consumer_owned_paths).not.toContain(".dev-tasks/");
    expect(manifest.consumer_owned_paths).not.toContain(".dev-tasks");
  });
});
