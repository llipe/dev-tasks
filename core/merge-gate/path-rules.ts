/**
 * The steps before the door (specification §8.1, §8.2; D-22, D-36, D-48,
 * D-51, D-53, D-58): the rules step, and what the fleet and the fallback may
 * do with the selected request. Pure: `now` is the only clock (D-54).
 *
 * - Rules step: no file is no gate; an invalid or unreadable file, or
 *   `fleet_app: null` (D-51, D-66), is a rules refusal (answered on the
 *   fleet path, printed on the fallback).
 * - Fleet path: a request with any trusted answer, of any marker version, is
 *   nothing to do; otherwise evaluate.
 * - Fallback path: a request with trusted answers is evaluated only when every
 *   one is a `v1` `error` written by the fleet (a refusal is a decision,
 *   PRD BR-1); any other answer, an unknown version included, is nothing. An
 *   unanswered request is evaluated once it is at least
 *   `fleet_silence_minutes` old, timed from its creation; before that, wait,
 *   with the minutes remaining rounded up.
 */
import { answersTo } from "./comment.js";
import { APP_SLUG, parseRules, type MergeGateRules } from "./rules.js";
import type { GatePath, IssueComment, Permissions } from "./snapshot.js";

export type RulesStep =
  | { kind: "no-gate" }
  | {
      kind: "refusal";
      /** The key of the first error (`file` for the whole file). */
      key: string;
      error: string;
      /**
       * The fleet App the invalid file still names, if any, so an earlier
       * refusal from the fleet is recognised and not repeated.
       */
      fleet_app: string | null;
    }
  | { kind: "rules"; rules: MergeGateRules };

/**
 * The rules file as the snapshot layer found it on the default branch: its
 * text, `null` when it is absent, or the reason it exists but cannot be read
 * as a file (a directory, a symlink, too large for the contents API).
 */
export type RulesSource = string | null | { problem: string };

/** The rules step (§8.1). */
export function rulesStep(source: RulesSource, path: GatePath): RulesStep {
  if (source === null) return { kind: "no-gate" };
  if (typeof source !== "string") {
    return { kind: "refusal", key: "file", error: `file: ${source.problem}`, fleet_app: null };
  }
  const text = source;
  const parsed = parseRules(text);
  if (!parsed.ok) {
    return {
      kind: "refusal",
      key: parsed.key,
      error: parsed.error,
      fleet_app: readableFleetApp(text),
    };
  }
  // D-51 on the fleet path; D-66 on the fallback, which without a named fleet
  // App cannot tell a fleet refusal from silence.
  if (parsed.rules.fleet_app === null) {
    return {
      kind: "refusal",
      key: "fleet_app",
      error:
        path === "fleet"
          ? "fleet_app: is null, so no fleet answer can be trusted; name the fleet's GitHub App"
          : "fleet_app: is null, so a fleet answer cannot be told from fleet silence; name the fleet's GitHub App",
      fleet_app: null,
    };
  }
  return { kind: "rules", rules: parsed.rules };
}

/** `fleet_app` from a file that failed validation, when it is still a valid slug. */
function readableFleetApp(text: string): string | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    if (!Object.hasOwn(value, "fleet_app")) return null;
    const app = (value as Record<string, unknown>).fleet_app;
    return typeof app === "string" && APP_SLUG.test(app) ? app : null;
  } catch {
    return null;
  }
}

export interface RouteInput {
  path: GatePath;
  /** The selected request (`selectRequest`). */
  request: IssueComment;
  /** Every comment on the pull request. */
  comments: readonly IssueComment[];
  permissions: Permissions;
  fleet_app: string | null;
  fleet_silence_minutes: number;
  now: Date;
}

export type Route =
  | { action: "nothing"; detail: string }
  | { action: "wait"; minutes_remaining: number; detail: string }
  | { action: "evaluate"; fallback_reason: string | null };

const MINUTE = 60_000;

/** What the path may do with the request (§8.2 steps 2 and 3). */
export function routeRequest(input: RouteInput): Route {
  const { request } = input;
  const answers = answersTo(request.id, input.comments, input.fleet_app, input.permissions);

  if (input.path === "fleet") {
    if (answers.length > 0) {
      return {
        action: "nothing",
        detail: `request ${request.id} is already answered (comment ${answers[0].comment.id})`,
      };
    }
    return { action: "evaluate", fallback_reason: null };
  }

  if (answers.length > 0) {
    const blocking = answers.find(
      (a) =>
        !(
          a.parsed.known &&
          a.parsed.marker.outcome === "error" &&
          a.parsed.marker.path === "fleet"
        ),
    );
    if (blocking === undefined) return { action: "evaluate", fallback_reason: "fleet error" };
    const p = blocking.parsed;
    const what = p.known
      ? `${p.marker.outcome} by the ${p.marker.path} path`
      : `a merge-gate:v${p.version} marker, outcome unknown`;
    return {
      action: "nothing",
      detail: `request ${request.id} is already answered (${what}, comment ${blocking.comment.id}); a refusal is a decision`,
    };
  }

  const created = Date.parse(request.created_at);
  if (Number.isNaN(created)) {
    return {
      action: "nothing",
      detail: `request ${request.id} has no readable creation time, so fleet silence cannot be timed`,
    };
  }
  const age = input.now.getTime() - created;
  const threshold = input.fleet_silence_minutes * MINUTE;
  if (age < threshold) {
    const remaining = Math.ceil((threshold - age) / MINUTE);
    return {
      action: "wait",
      minutes_remaining: remaining,
      detail: `waiting for the fleet: ${remaining} minutes remaining of ${input.fleet_silence_minutes}`,
    };
  }
  return {
    action: "evaluate",
    fallback_reason: `fleet silent ${Math.floor(age / MINUTE)} minutes`,
  };
}
