import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// S-009 (#380) completion-gate QA: assertions that close the gaps a mutation
// pass over the S-008 review fixes (D-88 to D-91) found in
// parallel-lanes-merge-gate.test.ts. Each test names the mutation it kills.
// Sources: D-74, D-88, D-89, D-90, D-91 in workstream/decisions-merge-gate.md.

const SKILL = ".claude/skills/parallel-lanes";
const read = (file: string): string => readFileSync(`${SKILL}/${file}`, "utf8");
const FILES = [
  "SKILL.md",
  "references/lifecycle.md",
  "references/coordinator.md",
  "references/worker.md",
  "references/shared-state.md",
  "references/prep.md",
];

const section = (text: string, start: string, end: string): string =>
  text.split(start)[1]?.split(end)[0] ?? "";

/** Clauses: split on sentence ends, semicolons, colons and line breaks. */
const clauses = (text: string): string[] =>
  text
    .split(/(?<=[.;:])\s+|\n/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

const all = (): { file: string; clause: string }[] =>
  FILES.flatMap((file) => clauses(read(file)).map((clause) => ({ file, clause })));

const lanesEntry = (): string =>
  readFileSync("CHANGELOG.md", "utf8")
    .split("\n")
    .find((line) => line.startsWith("- feat(parallel-lanes): danny asks the merge gate")) ?? "";

describe("parallel-lanes and the merge gate: completion-gate QA (S-009)", () => {
  it("QA2-1: SKILL.md § 6 lifecycle line points to § 5 for when danny asks (D-89; kills M2)", () => {
    const lifecycle = section(read("SKILL.md"), "## 6. Lifecycle, in one line", "\n## ");
    expect(lifecycle).toContain("asks the merge gate (§ 5 says when)");
  });

  it("QA2-2: coordinator 'What holds merges' defers the fallback too (D-88; kills M10)", () => {
    expect(read("references/coordinator.md")).toContain(
      "do not post `/merge` while that lock is held or while `main` is red, and do not run the fallback then either (§ The merge gate)",
    );
  });

  it("QA2-3: the CHANGELOG lanes entry states D-88, D-89's invalid-file case, D-90 and D-91 (kills M23, M24, M25)", () => {
    const entry = lanesEntry();
    expect(entry).toContain(
      "(an invalid file is asked, so the gate's `rules` refusal reaches the owner)",
    );
    expect(entry).toContain(
      "neither the request nor that fallback runs while the `production-infra` lock is held or `main` is red",
    );
    expect(entry).toContain("danny does not ask about danny's own pull requests");
    expect(entry).toContain(
      "reports a merge without a gate comment only for a pull request danny asked about",
    );
  });

  it("QA2-4: no lanes clause lets the request or the fallback run while production-infra is held or main is red (D-88; kills M26)", () => {
    const acts = /`\/merge`|\bfallback\b|merge-gate evaluate/;
    const held = /`main` is red|\bmain is red\b|`production-infra`/;
    const deferred = /\bneither\b|\bnot\b|\bwaits?\b|\bnever\b|\buntil\b|\bholds?\b/i;
    const hits = all().filter(({ clause }) => acts.test(clause) && held.test(clause));
    expect(hits.length).toBeGreaterThanOrEqual(3);
    for (const { file, clause } of hits) {
      expect(clause, `${file}: ${clause}`).toMatch(deferred);
    }
  });

  it("QA2-5: every clause that puts /merge on the roadmap PR or danny's own PR forbids it (D-90; kills M27)", () => {
    const own = /\broadmap PR\b|\bdanny's own\b|\byou opened\b|\byour own PR\b/;
    const asks = /`\/merge|\bask(s)? the gate\b|\bask(s)? the merge gate\b/;
    const hits = all().filter(({ clause }) => own.test(clause) && asks.test(clause));
    expect(hits.length).toBeGreaterThanOrEqual(2);
    for (const { file, clause } of hits) {
      expect(clause, `${file}: ${clause}`).toMatch(/\bnot\b|\bnever\b/);
    }
  });

  it("QA2-6: every clause about a rules file that does not parse says it is asked (D-89; kills M28)", () => {
    const invalid =
      /\binvalid (rules )?file\b|\bdoes not parse\b|\bfails to parse\b|\bunparsable\b/i;
    const hits = all().filter(({ clause }) => invalid.test(clause));
    expect(hits.length).toBeGreaterThanOrEqual(2);
    for (const { file, clause } of hits) {
      expect(clause, `${file}: ${clause}`).toMatch(/\bis asked\b/);
    }
  });

  it("QA2-7: the merged-without-gate-comment report appears once, scoped to pull requests danny asked about (D-91; kills M29)", () => {
    const noComment = /\b(no|without a) gate comment\b/i;
    const hits = all().filter(({ clause }) => noComment.test(clause));
    expect(hits.map((h) => h.file)).toEqual(["references/coordinator.md"]);
    const gate = section(read("references/coordinator.md"), "## The merge gate", "\n## ");
    expect(gate).toContain(
      "A merged PR with no gate comment on it is reported to the owner at once. That covers only a pull request you asked the gate about (D-74)",
    );
  });
});
