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

// S-009 (#380), task 9.15: the S-008 review fixes. Decisions D-88 to D-91 in
// workstream/decisions-merge-gate.md; audit findings F-1 to F-5 and F-7.
describe("parallel-lanes and the merge gate: S-008 review fixes (D-88 to D-91)", () => {
  const TRIGGER =
    "when `.dev-tasks/merge-gate.json` exists on `main`, unless it parses and every door in it is `off`";
  const TRIGGER_FILES = [
    "SKILL.md",
    "references/lifecycle.md",
    "references/coordinator.md",
    "references/shared-state.md",
  ];
  const l5 = (): string => section(read("references/lifecycle.md"), "## L5", "## L6");
  const gate = (): string =>
    section(read("references/coordinator.md"), "## The merge gate", "\n## ");

  it("D-89: one trigger wording in SKILL.md, lifecycle, coordinator and shared-state (F-1, F-2)", () => {
    for (const file of TRIGGER_FILES) {
      expect(read(file), file).toContain(TRIGGER);
    }
    for (const file of FILES) {
      const text = read(file);
      expect(text, file).not.toContain("sets at least one door");
      expect(text, file).not.toContain("when the repository has one");
      expect(text, file).not.toContain("has a merge-gate rules file");
      expect(text, file).not.toContain("exists on `main` and sets");
    }
  });

  it("D-89: an invalid rules file is still asked, so the gate's rules refusal reaches the owner", () => {
    const invalid = "an invalid file is asked too, so the gate's `rules` refusal reaches the owner";
    expect(l5()).toContain(invalid);
    expect(gate()).toContain(invalid);
  });

  it("FR-29: a fleet error answer also triggers the single fallback run (F-5)", () => {
    expect(gate()).toContain(
      "or the answer is an `error` from the fleet, run `dev-tasks merge-gate evaluate <pr>` once",
    );
  });

  it("D-88: neither the request nor the fallback runs while production-infra is locked or main is red, in L5 and coordinator (F-4)", () => {
    expect(l5()).toContain(
      "danny neither posts `/merge` nor runs the fallback while the `production-infra` lock is held or `main` is red",
    );
    expect(gate()).toContain(
      "Neither post `/merge` nor run the fallback while the `production-infra` lock is held or `main` is red",
    );
    const waits =
      "the fallback waits until the lock is released and `main` is green, and still never runs after a refusal";
    expect(l5()).toContain(waits);
    expect(gate()).toContain(waits);
  });

  it("D-90: danny does not ask the gate about danny's own pull requests; the owner merges them", () => {
    expect(l5()).toContain(
      "danny does not ask the gate about danny's own pull requests, the roadmap PR included; the owner merges them",
    );
    expect(gate()).toContain(
      "You do not post `/merge` on a pull request you opened, the roadmap PR included.",
    );
  });

  it("D-91: the merged-without-gate-comment report covers only a pull request danny asked about (F-3)", () => {
    expect(gate()).toContain(
      "That covers only a pull request you asked the gate about (D-74); an owner merge of a pull request you never asked about is not reported.",
    );
  });

  it("CHANGELOG: the lanes entry names the fleet error answer as a fallback trigger and the D-89 trigger (F-7)", () => {
    const entry =
      readFileSync("CHANGELOG.md", "utf8")
        .split("\n")
        .find((line) => line.startsWith("- feat(parallel-lanes): danny asks the merge gate")) ?? "";
    expect(entry).toContain("or at once after an `error` answer from the fleet");
    expect(entry).toContain("unless it parses and every door in it is `off`");
    expect(entry).not.toContain("sets a door to `shadow` or `on`");
  });
});

// S-009 review (D-93): the gate does not read lanes locks; the owner sets the
// merge hold for a production window, and danny reports, never sets, a hold.
describe("D-93: the gate does not read lanes locks", () => {
  const flat = (t: string) => t.replace(/\s+/g, " ");
  const texts = {
    "references/coordinator.md": flat(
      section(read("references/coordinator.md"), "## The merge gate", "## Numbers are yours"),
    ),
    "references/lifecycle.md": flat(section(read("references/lifecycle.md"), "## L5", "## L6")),
  };

  for (const [file, text] of Object.entries(texts)) {
    it(`${file} states the limit and who sets the hold`, () => {
      expect(text).toContain("**The gate does not read lanes locks** (D-93)");
      expect(text).toContain(
        "a `/merge` posted before the `production-infra` lock was taken is not held by that lock and can still be answered, and merged, during the lock",
      );
      expect(text).toMatch(/For a production window,? the owner sets the merge hold/);
      expect(text).toMatch(
        /red `main` after a gate merge with no hold to the owner and (?:do|does) not set the hold/,
      );
    });
  }

  it("no lanes file tells danny to set the merge hold", () => {
    for (const file of FILES) {
      expect(read(file), file).not.toMatch(/--add-label merge-hold/);
    }
  });
});
