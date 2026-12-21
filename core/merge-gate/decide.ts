/**
 * `decide`: the decision layer's entry point for a valid rules file and a
 * selected request (specification §8.1, §8.3, §8.4; D-48). Pure: it reads
 * the snapshot, the rules and the `now` it is given, and nothing else.
 *
 * Order (D-48): the door and its mode, then the conditions. A door set to
 * `off` gives `nothing` for every reason, a stale request included. A
 * no-door pull request gives `no-door` only when at least one door is not
 * `off`. In release 1 a standard door set to `on` is evaluated as `shadow`,
 * flagged in the decision (PRD FR-27, AC-12). A failed condition is
 * `not-merged` in `on` and `would-not-merge` in `shadow`.
 *
 * The rules-file step, request selection and the fallback's path rules come
 * before this and are S-003's; the merge call that turns `merge` into
 * `merged` is S-004's.
 */
import { evaluateConditions } from "./conditions.js";
import { selectDoor } from "./doors.js";
import type { DoorMode } from "./rules.js";
import type { DecideInput, Decision } from "./snapshot.js";

export function decide(input: DecideInput): Decision {
  const { rules, snapshot } = input;
  const sha = snapshot.pull_request.head_sha;
  const selection = selectDoor(rules, snapshot);

  if (selection.door === "none") {
    const anyDoorOpen =
      rules.doors.documentation.mode !== "off" || rules.doors.standard.mode !== "off";
    if (!anyDoorOpen) {
      return nothing("none", null, sha, "every door is off");
    }
    const conditions = evaluateConditions(rules, snapshot, selection);
    return {
      outcome: "no-door",
      door: "none",
      mode: null,
      forced_shadow: false,
      failed: "files",
      conditions,
      detail: selection.detail,
      sha,
    };
  }

  const door = selection.door;
  const configured = rules.doors[door].mode;
  if (configured === "off") {
    return nothing(door, "off", sha, `the ${door} door is off`);
  }
  const forced = door === "standard" && configured === "on";
  const mode: DoorMode = forced ? "shadow" : configured;

  const conditions = evaluateConditions(rules, snapshot, selection);
  const firstFailure = conditions.find((r) => !r.pass) ?? null;
  const shadow = mode === "shadow";
  const outcome: Decision["outcome"] =
    firstFailure === null
      ? shadow
        ? "would-merge"
        : "merge"
      : shadow
        ? "would-not-merge"
        : "not-merged";
  const note = forced ? " (standard door set to on, evaluated as shadow in release 1)" : "";
  return {
    outcome,
    door,
    mode,
    forced_shadow: forced,
    failed: firstFailure?.name ?? null,
    conditions,
    detail:
      (firstFailure === null
        ? `every condition holds at ${sha.slice(0, 7)}`
        : `${firstFailure.name}: ${firstFailure.detail}`) + note,
    sha,
  };
}

function nothing(
  door: Decision["door"],
  mode: DoorMode | null,
  sha: string,
  detail: string,
): Decision {
  return {
    outcome: "nothing",
    door,
    mode,
    forced_shadow: false,
    failed: null,
    conditions: [],
    detail,
    sha,
  };
}
