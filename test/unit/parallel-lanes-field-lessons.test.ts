import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SKILL = ".claude/skills/parallel-lanes";
const read = (file: string): string => readFileSync(`${SKILL}/${file}`, "utf8");

describe("parallel-lanes lessons from real use", () => {
  it("a merge request carries evidence read at the head commit", () => {
    const l5 = read("references/lifecycle.md").split("## L5")[1]?.split("## L6")[0] ?? "";
    expect(l5).toContain("### The evidence line");
    expect(l5).toContain("Evidence at <short sha>");
    expect(l5).toContain("`not reviewed` is not `clear`");
    expect(l5).toContain("danny marks it ready, not the worker");
  });

  it("every review finding ends in a recorded state, and blocking returns the PR to draft", () => {
    const loop =
      read("references/lifecycle.md").split("### The review loop")[1]?.split("## L6")[0] ?? "";
    expect(loop).toContain("`blocking` takes the PR back to draft");
    for (const state of ["fixed in <sha>", "not a defect:", "follow-up #<issue>"]) {
      expect(loop).toContain(state);
    }
    expect(loop).toContain("A finding that arrives after the merge");
    expect(read("references/shared-state.md")).toContain("| `REVIEW`");
    expect(read("references/worker.md")).toContain("A `REVIEW` from danny");
  });

  it("merging to main stays with the owner, or the merge gate through a door set to on (D-56)", () => {
    expect(read("references/lifecycle.md")).toContain(
      "No session merges: danny asks the gate, and no session changes its rules or a door's mode.",
    );
    expect(read("SKILL.md")).toMatch(
      /Merge to `main`\s*\|\s*\*\*owner\*\*, or the merge gate through a door set to `on`/,
    );
  });

  it("the coordinator decides alone only with a source, and corrects in the open", () => {
    const coordinator = read("references/coordinator.md");
    expect(coordinator).toContain("DECISION (danny, reversible): question → decision · source");
    expect(coordinator).toContain("CORRECTION:");
    expect(coordinator).toContain("## What you tell the owner is checked first");
    expect(coordinator).toContain("## Numbers are yours to hand out");
  });

  it("a ready pull request that goes red is withdrawn", () => {
    expect(read("references/coordinator.md")).toContain("gh pr ready --undo");
  });

  it("a lock has a hard stop and its clock starts at the holder's start", () => {
    expect(read("references/coordinator.md")).toContain("The clock starts at the holder's `START`");
    expect(read("references/shared-state.md")).toContain("`start <lock>`");
    expect(read("references/worker.md")).toContain("LOCK: start <lock>");
  });

  it("the log has one format, in UTC", () => {
    expect(read("references/shared-state.md")).toContain(
      "`YYYY-MM-DDTHH:MMZ · <agent>-<lane> · <KIND>: <event>`",
    );
  });

  it("the owner's pronouns come from config in every boot prompt", () => {
    expect(JSON.parse(read("config.defaults.json")).owner_pronouns).toBe("they/them");
    for (const file of ["references/worker.md", "references/prep.md"]) {
      expect(read(file)).toContain("<owner_pronouns>");
    }
  });

  it("the field lessons table is linked from the skill's entry point", () => {
    expect(read("SKILL.md")).toContain("§ What real use taught");
    expect(read("references/lifecycle.md")).toContain("## What real use taught");
  });
});
