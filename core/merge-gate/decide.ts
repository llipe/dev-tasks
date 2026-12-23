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
 * `decideGate` is the whole pure sequence of §8.1: the rules step, request
 * selection, the path rules and the fallback's timing (`path-rules.ts`),
 * then `decide`, then the fallback's door rule (D-55). The merge call that
 * turns `merge` into `merged` is the snapshot layer's (S-004).
 */
import { evaluateConditions } from "./conditions.js";
import { selectDoor } from "./doors.js";
import { answersTo, isFleetRulesRefusal } from "./comment.js";
import { routeRequest, rulesStep } from "./path-rules.js";
import { selectRequest } from "./request.js";
import type { DoorMode, MergeGateRules } from "./rules.js";
import type {
  DecideInput,
  Decision,
  GateDecision,
  GateInput,
  GatePath,
  GateSnapshot,
  IssueComment,
} from "./snapshot.js";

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

/** The fallback acts through the documentation door only (D-22, D-55, PRD FR-31). */
export const FALLBACK_NO_DOOR = "no door for the local fallback";

/** What the steps before the door read: no files, checks or hold yet (§8.1, §8.2). */
export interface PreDoorInput {
  rules_text: GateInput["rules_text"];
  path: GatePath;
  /** Every comment on the pull request, the requests included. */
  comments: GateSnapshot["comments"];
  permissions: GateSnapshot["permissions"];
  /** The head commit. */
  sha: string;
  now: Date;
}

/**
 * The steps before the door (§8.1, §8.2): either a decision that ends the
 * sequence (no gate, a rules refusal, no request, an answered request,
 * `wait`), or the parsed rules and the request the door must judge. The
 * snapshot layer runs this first, so it reads files, checks and the hold
 * only for a request it will answer; `decideGate` runs it again over the
 * whole snapshot.
 */
export type PreDoor =
  | { kind: "stop"; decision: GateDecision }
  | {
      kind: "door";
      rules: MergeGateRules;
      request: IssueComment;
      fallback_reason: string | null;
    };

/** A decision that stops the sequence: `nothing` unless `over` says otherwise. */
function stopDecision(
  path: GatePath,
  sha: string,
  detail: string,
  over: Partial<GateDecision> = {},
): GateDecision {
  return {
    outcome: "nothing",
    path,
    door: null,
    mode: null,
    forced_shadow: false,
    failed: null,
    conditions: [],
    detail,
    sha,
    request: null,
    fallback_reason: null,
    minutes_remaining: null,
    ...over,
  };
}

export function decidePreDoor(input: PreDoorInput): PreDoor {
  const { path, comments, permissions, sha, now } = input;
  const stop = (detail: string, over: Partial<GateDecision> = {}): PreDoor => ({
    kind: "stop",
    decision: stopDecision(path, sha, detail, over),
  });

  const rules = rulesStep(input.rules_text, path);
  if (rules.kind === "no-gate") return stop("no rules file at .dev-tasks/merge-gate.json: no gate");

  const request = selectRequest(comments, permissions);

  if (rules.kind === "refusal") {
    // The fallback prints a rules refusal and posts nothing (D-48).
    if (path === "fallback") return stop(rules.error, { failed: "rules", request });
    if (request === null) return stop(`no request to answer; ${rules.error}`, { failed: "rules" });
    // D-65: the fleet's own earlier refusal counts from any `[bot]` account,
    // since an unreadable file may not name `fleet_app`.
    const earlier = [
      ...answersTo(request.id, comments, rules.fleet_app, permissions).map((a) => a.comment),
      ...comments.filter((c) => isFleetRulesRefusal(c, request.id)),
    ];
    if (earlier.length > 0) {
      return stop(
        `request ${request.id} is already answered (comment ${earlier[0].id}); ${rules.error}`,
        { failed: "rules", request },
      );
    }
    return stop(rules.error, { outcome: "not-merged", door: "none", failed: "rules", request });
  }

  if (request === null) return stop("no request from an account with write permission");

  const route = routeRequest({
    path,
    request,
    comments,
    permissions,
    fleet_app: rules.rules.fleet_app,
    fleet_silence_minutes: rules.rules.fleet_silence_minutes,
    now,
  });
  if (route.action === "nothing") return stop(route.detail, { request });
  if (route.action === "wait") {
    return stop(route.detail, {
      outcome: "wait",
      request,
      minutes_remaining: route.minutes_remaining,
    });
  }
  return { kind: "door", rules: rules.rules, request, fallback_reason: route.fallback_reason };
}

/**
 * The whole pure sequence of §8.1 for one pull request (D-48): rules, then
 * the request and the path rules, then the door and its conditions. Reads
 * nothing but its input; `now` is the only clock.
 */
export function decideGate(input: GateInput): GateDecision {
  const { path, snapshot, now } = input;
  const pre = decidePreDoor({
    rules_text: input.rules_text,
    path,
    comments: snapshot.comments,
    permissions: snapshot.permissions,
    sha: snapshot.pull_request.head_sha,
    now,
  });
  if (pre.kind === "stop") return pre.decision;
  const { request } = pre;

  const decision = decide({ rules: pre.rules, snapshot: { ...snapshot, request }, now });
  if (path === "fallback" && decision.door !== "documentation" && decision.outcome !== "nothing") {
    return stopDecision(path, decision.sha, FALLBACK_NO_DOOR, { door: decision.door, request });
  }
  return {
    ...decision,
    path,
    request,
    fallback_reason: decision.outcome === "nothing" ? null : pre.fallback_reason,
    minutes_remaining: null,
  };
}
