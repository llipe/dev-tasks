import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// S-008 (#379): parallel-lanes asks the merge gate and reports it.
// Test plan rows PT-8 to PT-16 in workstream/test-plan-merge-gate-release-1.md.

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

describe("parallel-lanes and the merge gate", () => {
  it("PT-8: SKILL.md § 5 gives merge to main to the owner, or the gate through a door set to on", () => {
    const whoDecides = section(read("SKILL.md"), "## 5. Who decides", "## 6.");
    expect(whoDecides).toMatch(
      /\|\s*Merge to `main`\s*\|\s*\*\*owner\*\*, or the merge gate through a door set to `on`\s*\|/,
    );
    // The combined owner row no longer carries merge to main on its own.
    expect(whoDecides).not.toMatch(/merge to `main`;[^|]*\|\s*\*\*owner\*\*\s*\|/);
    expect(whoDecides).toContain("no session merges");
  });

  it("PT-9: lifecycle L5 has danny post /merge <head sha> after marking ready, with a user token", () => {
    const l5 = section(read("references/lifecycle.md"), "## L5", "## L6");
    expect(l5).toContain("when `.dev-tasks/merge-gate.json` exists on `main`");
    expect(l5).toContain("right after marking the PR ready, danny posts `/merge <head sha>`");
    expect(l5).toContain("with a user token, never an App token");
    expect(l5).toMatch(/Evidence at <short sha>: .* · gate: <outcome>\n/);
    expect(l5).toContain(
      "**Owner gate:** review and merge to `main`, unless the merge gate merged",
    );
    expect(l5).toContain("No session merges");
  });

  it("PT-10: the brief has 'Merged without you' after 'Waiting on you', one line per gate merge, omitted when empty", () => {
    const brief = section(
      read("references/coordinator.md"),
      "## The owner's brief",
      "## Answering questions",
    );
    const waiting = brief.indexOf("\nWaiting on you:");
    const merged = brief.indexOf("\nMerged without you:");
    const priorities = brief.indexOf("\nPriorities:");
    expect(waiting).toBeGreaterThan(-1);
    expect(merged).toBeGreaterThan(waiting);
    expect(priorities).toBeGreaterThan(merged);
    expect(brief).toContain("one line per merge the gate made since the last brief");
    expect(brief).toContain("Omit the section when there is none");
  });

  it("PT-11: a refused or no-door pull request stays under 'Waiting on you' with the gate's reason", () => {
    const coordinator = read("references/coordinator.md");
    expect(coordinator).toContain(
      'A pull request the gate refused, or for which there is no door, stays under "Waiting on you" with the gate\'s reason',
    );
  });

  it("PT-12: danny runs the fallback once after 30 minutes, never after a refusal, and reports holds and fallback merges", () => {
    const gate = section(read("references/coordinator.md"), "## The merge gate", "\n## ");
    expect(gate).toContain("no answer for 30 minutes");
    expect(gate).toContain("run `dev-tasks merge-gate evaluate <pr>` once");
    expect(gate).toContain("never after a refusal");
    expect(gate).toContain("Report every merge hold");
    expect(gate).toContain("Report every fallback merge");
    expect(gate).toContain(
      "only after you have diagnosed the red run, or on the owner's word in your tab",
    );
  });

  it("PT-13: only the owner posts owner notes; a worker never posts /merge on its own PR or runs the gate", () => {
    const coordinator = read("references/coordinator.md");
    const worker = read("references/worker.md");
    const ownerNotes =
      "Only the owner posts `/merge miss <reason>` and `/merge unrelated <reason>`";
    expect(coordinator).toContain(ownerNotes);
    expect(worker).toContain(ownerNotes);
    expect(coordinator).toContain(
      "A worker never posts `/merge` on its own pull request and never runs the gate",
    );
    expect(worker).toContain(
      "You never post `/merge` on your own pull request and never run the merge gate",
    );
  });

  it("PT-14: shared-state lists a GATE log kind", () => {
    const kinds = section(read("references/shared-state.md"), "Kinds:", "\n");
    expect(kinds).toContain("`GATE`");
  });

  it("PT-15: no lanes file tells a session to merge or to edit the rules file", () => {
    for (const file of FILES) {
      const text = read(file);
      expect(text, file).not.toMatch(/gh pr merge/);
      expect(text, file).not.toMatch(/pulls\/[^/\s]+\/merge/);
      expect(text, file).not.toMatch(/mergePullRequest/);
      for (const line of text.split("\n")) {
        if (/merge-gate\.json/.test(line) && /\b(edit|change|write)/i.test(line)) {
          expect(line, `${file}: ${line}`).toMatch(/\bnever\b/i);
        }
      }
    }
  });

  it("PT-16: without a rules file the lifecycle reads as today", () => {
    const l5 = section(read("references/lifecycle.md"), "## L5", "## L6");
    expect(l5).toContain(
      "Without the file, or with every door `off`, skip that step: the merge request, the evidence line and the owner's merge read exactly as before.",
    );
    expect(l5).toContain("Leave the `gate` item out when the gate was not asked");
    expect(read("references/coordinator.md")).toContain(
      "Without `.dev-tasks/merge-gate.json` on `main`, none of this section applies",
    );
  });

  it("the old owner-only wording is gone from every lanes file (D-56, 8.11)", () => {
    for (const file of FILES) {
      const text = read(file);
      expect(text, file).not.toContain("Nobody else merges.");
      expect(text, file).not.toContain("evidence line → owner reviews and merges →");
      expect(text, file).not.toContain("The owner approves the plan and merges to main here");
    }
  });
});
