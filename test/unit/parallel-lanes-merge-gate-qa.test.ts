import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// S-008 (#379) completion-gate QA: assertions that close the gaps a mutation
// pass over the lanes prose found in parallel-lanes-merge-gate.test.ts (PT-8 to
// PT-16). Each test names the mutation it kills. Sources: specification §7 and
// §15.3, D-18, D-23, D-56, D-74 in workstream/decisions-merge-gate.md.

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

/** Clauses: split on sentence ends, semicolons, colons and ", and". */
const clauses = (text: string): string[] =>
  text
    .split(/(?<=[.;:])\s+|,\s+and\s+|\n/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

const gateSection = (): string =>
  section(read("references/coordinator.md"), "## The merge gate", "\n## ");

describe("parallel-lanes and the merge gate: completion-gate QA (S-008)", () => {
  it("QA-1: SKILL.md § 5 says danny, not a worker, posts the /merge request (D-18)", () => {
    const whoDecides = section(read("SKILL.md"), "## 5. Who decides", "## 6.");
    expect(whoDecides).toContain("only on a `/merge` request, which in lanes danny posts");
  });

  it("QA-2: the only App-token wording in the lanes files is 'never an App token' (spec §7)", () => {
    for (const file of FILES) {
      const text = read(file);
      const all = text.match(/\bApp token\b/g)?.length ?? 0;
      const negated = text.match(/never an App token\b/g)?.length ?? 0;
      expect(all, `${file}: an App token is named outside "never an App token"`).toBe(negated);
      expect(text, file).not.toMatch(/installation token/i);
    }
  });

  it("QA-3: danny asks and runs the fallback with a user token, never an App token (spec §7)", () => {
    const gate = gateSection();
    expect(gate).toContain(
      "post `/merge <head sha>` (lifecycle § L5), with a user token, never an App token",
    );
    expect(gate).toContain("never after a refusal, with the same user token");
  });

  it("QA-4: a shadow verdict or an unanswered request also stays under 'Waiting on you'", () => {
    const coordinator = read("references/coordinator.md");
    expect(coordinator).toContain(
      "so does one the gate gave a `shadow` verdict on, or did not answer",
    );
  });

  it("QA-5: a refusal is not re-asked, reworded or routed around", () => {
    expect(gateSection()).toContain(
      "Do not post `/merge` again for that commit, reword it, or route around it; the PR waits on the owner with the gate's reason",
    );
  });

  it("QA-6: a merged PR with no gate comment is reported at once (D-74)", () => {
    expect(gateSection()).toContain(
      "A merged PR with no gate comment on it is reported to the owner at once.",
    );
  });

  it("QA-7: danny does not ask while production-infra is locked or main is red", () => {
    expect(read("references/coordinator.md")).toContain(
      "The merge gate does not read locks: do not post `/merge` while that lock is held or while `main` is red",
    );
  });

  it("QA-8: danny never posts an owner note", () => {
    const gate = gateSection();
    expect(gate).toMatch(
      /Only the owner posts `\/merge miss <reason>` and `\/merge unrelated <reason>`\. You may suggest one in the brief, with the reason; you never post it\./,
    );
  });

  it("QA-9: danny does not ask the gate about a pull request it opened, the roadmap PR included", () => {
    const coordinator = read("references/coordinator.md");
    expect(gateSection()).toContain(
      "You do not post `/merge` on a pull request you opened, the roadmap PR included.",
    );
    expect(coordinator).toContain(
      "The owner merges it; you do not ask the gate about your own PR.",
    );
  });

  it("QA-10: every worker clause that names /merge or the gate CLI forbids it or reserves it to the owner", () => {
    for (const clause of clauses(read("references/worker.md"))) {
      if (/`\/merge|dev-tasks merge-gate/.test(clause)) {
        expect(clause, clause).toMatch(/\bnever\b|^Only the owner posts\b|^danny asks it\b/);
      }
    }
  });

  it("QA-11: the GATE log kind is written by danny alone", () => {
    const kinds = section(read("references/shared-state.md"), "Kinds:", "\n");
    expect(kinds).toContain("`GATE` (danny alone:");
  });

  it("QA-12: no lanes clause says only the owner merges without the gate exception (D-56)", () => {
    const ownerOnly =
      /\b(only the owner|nobody else|no one else|the owner alone)\b[^.]*\bmerges\b|\bonly the owner (may |can )?merge(s)? (to |into )?`?main/i;
    for (const file of FILES) {
      for (const clause of clauses(read(file))) {
        if (ownerOnly.test(clause)) {
          expect(clause, `${file}: ${clause}`).toMatch(/merge gate/);
        }
      }
    }
  });

  it("QA-13: every clause about changing the rules file or a door's mode is a prohibition", () => {
    const change =
      /\b(edit|edits|change|changes|write|writes|set|sets|turn|turns|flip|switch)\b[^.;]*\b(rules file|merge-gate\.json|doors?|door's mode)\b/i;
    // Permission modes ("the owner sets that mode") are not door modes; the
    // owner may set a door, a session never does.
    const permitted =
      /\bnever\b|\bno session\b|^the owner\b|\bthe owner has set\b|\bif the owner changed\b|merge-gate\.json` exists on `main` and sets\b/i;
    for (const file of FILES) {
      for (const clause of clauses(read(file))) {
        if (change.test(clause)) {
          expect(clause, `${file}: ${clause}`).toMatch(permitted);
        }
      }
    }
    expect(gateSection()).toContain(
      "you never change its rules file, a door's mode or its lists, not even to let a pull request through",
    );
  });
});
