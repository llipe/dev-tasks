/**
 * S-003 (#374): the rules step and the path rules: what the fleet and the
 * fallback may do with the selected request (specification §8.1, §8.2;
 * D-22, D-48, D-51, D-53, D-55, D-58). MU-40 to MU-43 of
 * `workstream/test-plan-merge-gate-release-1.md`, with the decided results of
 * its "Resolutions (v1.1)" table (A-13: the fallback acts at the threshold or
 * later, minutes remaining rounded up). `now` is a parameter; no clock is read.
 *
 * Acceptance criteria of S-003 to cases in this file:
 * - AC-5 (a version other than v1 is answered, outcome unknown; the fallback does nothing):
 *   "fallback answers" (MU-41)
 * - AC-6 (fleet path: an answered request is nothing to do): "fleet path" (MU-42)
 * - AC-7 (fallback timing at 29, 30, 31 minutes; minutes remaining rounded up): "fallback timing" (MU-40)
 * - AC-8 (fallback: any fleet outcome but error is nothing; error evaluates): "fallback answers" (MU-41)
 * - AC-10 (invalid rules: refused on the fleet path, printed on the fallback; fleet_app null
 *   on the fleet path is the same refusal): "rules step"
 * - Purity (MU-43): "reads no clock"
 * The end-to-end selections (AC-1, AC-9) run over the fixture cases in `decide.test.ts`.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderMarker, type GateMarker } from "#core/merge-gate/comment.js";
import { routeRequest, rulesStep, type RouteInput } from "#core/merge-gate/path-rules.js";
import { DEFAULT_RULES, serializeRules } from "#core/merge-gate/rules.js";
import type { IssueComment } from "#core/merge-gate/snapshot.js";

const HEAD = "4f9c2e7a1b3d5f6081a2c4e6f8b0d1e3a5c7e9f1";
const FLEET = "dev-tasks-fleet";
const CREATED = "2026-12-20T11:30:00Z";
const request: IssueComment = {
  id: 9001,
  user: { login: "coordinator" },
  body: "/merge 4f9c2e7",
  created_at: CREATED,
};

const at = (minutes: number) => new Date(Date.parse(CREATED) + minutes * 60_000);

function answer(
  over: Partial<GateMarker> & { login?: string; id?: number; raw?: string } = {},
): IssueComment {
  const { login, id, raw, ...m } = over;
  const marker: GateMarker = {
    request: 9001,
    door: "documentation",
    sha: HEAD,
    outcome: "not-merged",
    path: "fleet",
    ...m,
  };
  return {
    id: id ?? 9100,
    user: { login: login ?? (marker.path === "fleet" ? `${FLEET}[bot]` : "coordinator") },
    body: `${raw ?? renderMarker(marker)}\n**Merge gate: ...**`,
    created_at: "2026-12-20T11:31:00Z",
  };
}

const route = (over: Partial<RouteInput> = {}) =>
  routeRequest({
    path: "fallback",
    request,
    comments: [request],
    permissions: { coordinator: "write", reader: "read" },
    fleet_app: FLEET,
    fleet_silence_minutes: 30,
    now: at(31),
    ...over,
  });

describe("rules step (§8.1, D-48, D-51; S-003 AC-10)", () => {
  const valid = serializeRules({ ...DEFAULT_RULES, fleet_app: FLEET });

  it("no file is no gate on either path", () => {
    expect(rulesStep(null, "fleet")).toEqual({ kind: "no-gate" });
    expect(rulesStep(null, "fallback")).toEqual({ kind: "no-gate" });
  });

  it("a valid file gives its rules", () => {
    expect(rulesStep(valid, "fleet")).toMatchObject({ kind: "rules", rules: { fleet_app: FLEET } });
  });

  it("an invalid file is a refusal naming the first error, on both paths", () => {
    const text = valid.replace('"fleet_silence_minutes": 30', '"fleet_silence_minutes": 3');
    for (const path of ["fleet", "fallback"] as const) {
      expect(rulesStep(text, path)).toMatchObject({
        kind: "refusal",
        key: "fleet_silence_minutes",
        error: expect.stringContaining("fleet_silence_minutes"),
      });
    }
  });

  it("fleet_app null is a refusal on both paths (D-51, D-66)", () => {
    const text = serializeRules(DEFAULT_RULES);
    expect(rulesStep(text, "fleet")).toMatchObject({ kind: "refusal", key: "fleet_app" });
    expect(rulesStep(text, "fallback")).toMatchObject({
      kind: "refusal",
      key: "fleet_app",
      error: expect.stringContaining("silence"),
    });
  });

  it("an unreadable rules file (the contents API's problem) is a refusal naming the file", () => {
    expect(rulesStep({ problem: "is a directory, not a file" }, "fleet")).toEqual({
      kind: "refusal",
      key: "file",
      error: "file: is a directory, not a file",
      fleet_app: null,
    });
  });

  it("the refusal keeps the fleet App it could still read, for the answered check", () => {
    const text = valid.replace('"version": 1', '"version": 2');
    expect(rulesStep(text, "fleet")).toMatchObject({ kind: "refusal", fleet_app: FLEET });
    expect(rulesStep("not json", "fleet")).toMatchObject({ kind: "refusal", fleet_app: null });
    expect(rulesStep('{"fleet_app": "Bad Slug"}', "fleet")).toMatchObject({ fleet_app: null });
  });
});

describe("fleet path (MU-42; §8.2, S-003 AC-6)", () => {
  it.each([0, 1, 29, 600])("an unanswered request evaluates at age %d minutes", (m) => {
    expect(route({ path: "fleet", now: at(m) })).toEqual({
      action: "evaluate",
      fallback_reason: null,
    });
  });

  it.each([
    ["merged", "fleet"],
    ["error", "fleet"],
    ["not-merged", "fallback"],
    ["would-merge", "fallback"],
  ] as const)("an answer %s by %s is nothing to do", (outcome, path) => {
    const r = route({ path: "fleet", comments: [request, answer({ outcome, path })] });
    expect(r).toMatchObject({
      action: "nothing",
      detail: expect.stringContaining("already answered"),
    });
  });

  it("a v2 answer from the fleet App is nothing to do", () => {
    const v2 = answer({ raw: "<!-- merge-gate:v2 request=9001 path=fleet -->" });
    expect(route({ path: "fleet", comments: [request, v2] }).action).toBe("nothing");
  });

  it("an answer to another request does not count", () => {
    const other = answer({ request: 8000 });
    expect(route({ path: "fleet", comments: [request, other] }).action).toBe("evaluate");
  });

  it("a forged answer from a reader does not count", () => {
    const forged = answer({ path: "fallback", login: "reader" });
    expect(route({ path: "fleet", comments: [request, forged] }).action).toBe("evaluate");
  });
});

describe("fallback timing (MU-40; PRD AC-14, D-58, A-13; S-003 AC-7)", () => {
  it.each([
    [0, 30],
    [9.5, 21],
    [10, 20],
    [29, 1],
    [29.9, 1],
    [29.999, 1],
  ])("at %d minutes it waits %d minutes", (age, remaining) => {
    expect(route({ now: at(age) })).toEqual({
      action: "wait",
      minutes_remaining: remaining,
      detail: `waiting for the fleet: ${remaining} minutes remaining of 30`,
    });
  });

  it.each([
    [30, "fleet silent 30 minutes"],
    [30.5, "fleet silent 30 minutes"],
    [31, "fleet silent 31 minutes"],
    [600, "fleet silent 600 minutes"],
  ])("at %d minutes it evaluates (%s)", (age, reason) => {
    expect(route({ now: at(age) })).toEqual({ action: "evaluate", fallback_reason: reason });
  });

  it.each([
    [5, 4, 1, "wait"],
    [5, 5, null, "evaluate"],
    [120, 119, 1, "wait"],
    [120, 0, 120, "wait"],
    [120, 120, null, "evaluate"],
  ] as const)("threshold %d at %d minutes: %s remaining", (threshold, age, remaining, action) => {
    const r = route({ fleet_silence_minutes: threshold, now: at(age) });
    expect(r.action).toBe(action);
    if (r.action === "wait") expect(r.minutes_remaining).toBe(remaining);
  });

  it("is timed from creation, not from the last edit (MU-27)", () => {
    const edited = { ...request, updated_at: "2026-12-20T12:00:00Z" };
    expect(route({ request: edited, comments: [edited], now: at(31) }).action).toBe("evaluate");
  });

  it("a request whose creation time cannot be read is nothing (fail closed)", () => {
    const broken = { ...request, created_at: "yesterday" };
    expect(route({ request: broken, comments: [broken] })).toMatchObject({ action: "nothing" });
  });

  it("a request dated after now waits the whole threshold or more", () => {
    const r = route({ now: at(-2) });
    expect(r).toMatchObject({ action: "wait", minutes_remaining: 32 });
  });
});

describe("fallback answers (MU-41; PRD AC-15, FR-29, FR-30, D-53; S-003 AC-5, AC-8)", () => {
  const outcomes = [
    "merged",
    "not-merged",
    "would-merge",
    "would-not-merge",
    "no-door",
    "error",
  ] as const;

  it.each(outcomes.flatMap((o) => (["fleet", "fallback"] as const).map((p) => [o, p] as const)))(
    "an answer %s written by the %s path",
    (outcome, path) => {
      const r = route({ now: at(2), comments: [request, answer({ outcome, path })] });
      if (outcome === "error" && path === "fleet") {
        expect(r).toEqual({ action: "evaluate", fallback_reason: "fleet error" });
      } else {
        expect(r.action).toBe("nothing");
      }
    },
  );

  it("a fleet error followed by the fallback's own answer is nothing (a refusal is a decision)", () => {
    const comments = [
      request,
      answer({ outcome: "error", id: 9100 }),
      answer({ outcome: "not-merged", path: "fallback", id: 9101 }),
    ];
    expect(route({ comments }).action).toBe("nothing");
  });

  it("two fleet errors still let the fallback act", () => {
    const comments = [
      request,
      answer({ outcome: "error", id: 9100 }),
      answer({ outcome: "error", id: 9101 }),
    ];
    expect(route({ comments, now: at(1) })).toEqual({
      action: "evaluate",
      fallback_reason: "fleet error",
    });
  });

  it.each([
    "<!-- merge-gate:v2 request=9001 door=documentation outcome=error path=fleet -->",
    `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=error path=fleet extra=1 -->`,
  ])("an answer of unknown form %s is outcome unknown: nothing", (raw) => {
    expect(route({ comments: [request, answer({ raw })] })).toMatchObject({
      action: "nothing",
      detail: expect.stringContaining("outcome unknown"),
    });
  });

  it("a forged fleet error from github-actions[bot] does not let the fallback act early", () => {
    const forged = answer({ outcome: "error", login: "github-actions[bot]" });
    expect(route({ now: at(2), comments: [request, forged] }).action).toBe("wait");
  });

  it("a forged refusal from a reader does not stop the fallback (FX-74)", () => {
    const forged = answer({ outcome: "not-merged", path: "fleet", login: "reader" });
    expect(route({ comments: [request, forged] }).action).toBe("evaluate");
  });

  it("with fleet_app null a fleet error is not trusted: the fallback waits for silence", () => {
    const err = answer({ outcome: "error" });
    expect(route({ fleet_app: null, now: at(2), comments: [request, err] }).action).toBe("wait");
  });
});

describe("reads no clock (MU-43)", () => {
  afterEach(() => vi.useRealTimers());

  it("the same inputs give the same result a year later", () => {
    const first = [route({ now: at(10) }), route({ path: "fleet" }), rulesStep(null, "fleet")];
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-12-20T12:00:00Z"));
    expect([route({ now: at(10) }), route({ path: "fleet" }), rulesStep(null, "fleet")]).toEqual(
      first,
    );
  });
});
