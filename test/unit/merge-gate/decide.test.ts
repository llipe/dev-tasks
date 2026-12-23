/**
 * S-002 (#373): door selection, the six door conditions and `decide`, over
 * the decision fixture set `test/fixtures/merge-gate/cases/` (specification
 * §8.1, §8.3, §8.4, §14; D-15, D-28, D-40, D-47 to D-50). MU-44, MU-45 and
 * MU-47 and the S-002 `FX` cases of `workstream/test-plan-merge-gate-release-1.md`,
 * updated to the decided results of its "Resolutions (v1.1)" table. Each case
 * is a delta on `_base.json`: objects merge, arrays and values replace.
 *
 * `merge` is the decision layer's instruction to merge; the snapshot layer
 * (S-004) reports it as `merged`.
 *
 * S-003 (#374) runs every case through `decideGate`, the whole pure sequence of
 * §8.1: the rules step, request selection, the path rules and fallback timing,
 * then `decide`. A case may set `path` (default `fleet`), `now` (default the
 * base's), and `rules_text` (the raw file, or `null` for no file; default the
 * serialised `rules`). The base's `request` is appended to `comments`; a case
 * that sets `request: null` lists its requests in `comments`. The base's
 * `permissions` stand for the collaborator permission endpoint (D-51).
 *
 * Acceptance criteria of S-003 to fixture cases (the rest are in `request.test.ts`,
 * `comment.test.ts` and `path-rules.test.ts`):
 * - AC-1 (newest request by form and writer): FX-61, FX-62, FX-62b, FX-62c, FX-63, FX-63b, FX-80, FX-80b, FX-80c
 * - AC-2 (well formed, any case; stale, bare, malformed fail request under the door's mode):
 *   FX-59, FX-60, FX-60b-g, FX-80, FX-82, FX-86, FX-87
 * - AC-4 (trust by path; github-actions[bot] never): FX-62c, FX-74, FX-74b, FX-74c
 * - AC-5 (a version other than v1 answers, outcome unknown): FX-64b, FX-84
 * - AC-6 (fleet path: answered is nothing): FX-64, FX-64b, FX-64c, FX-80c
 * - AC-7 (fallback timing): FX-65, FX-65b, FX-65c, FX-66, FX-75, FX-76, FX-82
 * - AC-8 (fallback after a fleet answer): FX-67, FX-68, FX-69a-c, FX-70, FX-73, FX-83, FX-85
 * - AC-9 (fallback: standard door and no door give nothing): FX-71, FX-72; "BR-5 sweep" below
 * - AC-10 (rules refusal on the fleet path only; fleet_app null): FX-78, FX-78b-g, FX-79
 * - AC-12 (owner notes are not requests): FX-81, FX-81b, FX-81c
 * - AC-13 (hardening D-60, D-62): FX-14b, FX-14d-f, FX-48, FX-48c-g
 *
 * Acceptance criteria of S-002 to fixture cases:
 * - AC-1 (documentation door; runbook, ADR, CLAUDE.md, rules file give no door, first named):
 *   FX-01, FX-02, FX-03, FX-04, FX-05, FX-06, FX-15a-c, FX-16, FX-16b, FX-17, FX-18
 * - AC-2 (rename out of docs/runbooks/ gives no door): FX-07, FX-08
 * - AC-3 (standard door; 0 or >= 3,000 files no door; a rename counts once, both paths checked):
 *   FX-09, FX-10, FX-11, FX-12, FX-13, FX-14, FX-14b, FX-14c, FX-18b, FX-18c; "door selection limits" below
 * - AC-4 (each condition fails alone): state FX-28 to FX-33; checks FX-34 to FX-39, FX-42a-d;
 *   review FX-43, FX-46; hold FX-53; request FX-59, FX-59b, FX-60, FX-60b-f
 * - AC-5 (every page of checks read): FX-42e, FX-39b
 * - AC-6 (no checks passes): FX-40, FX-40b, FX-41
 * - AC-7 (standard door review needs the newest trusted verdict `clear` at head):
 *   FX-23, FX-24, FX-25, FX-25b-d, FX-45, FX-45b, FX-46, FX-47, FX-48, FX-48b, FX-49, FX-50
 *
 * Hardening of S-003 AC-13 in these modules: D-60 (a marked reviewer comment with an
 * unrecognised header fails `review` on every door) FX-48, FX-48c-g; D-62 (distinct file
 * names against `changed_files`) FX-14b, FX-14d-f; D-63 is MU-19 in `rules.test.ts`.
 * - AC-8 (hold active when null, unreadable, or open and labelled): FX-51 to FX-56
 * - AC-9 (standard `on` evaluated as `shadow`, flagged): FX-22, FX-22b
 * - AC-10 (`off` gives `nothing`, a stale request included; `no-door` only when a door is not off):
 *   FX-19, FX-19b, FX-19c, FX-26, FX-27a-c
 * - AC-11 (`would-not-merge: <c>` in shadow, `not-merged: <c>` in on): FX-20, FX-21, FX-22b, FX-58, FX-59b, and every not-merged case
 * - AC-12 (every result listed, first failure named in the fixed order): FX-57, FX-58, FX-58b; "every case" invariants below
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decide, decideGate, decidePreDoor } from "#core/merge-gate/decide.js";
import { selectDoor } from "#core/merge-gate/doors.js";
import { parseRules, serializeRules, type MergeGateRules } from "#core/merge-gate/rules.js";
import {
  CONDITION_ORDER,
  type DecideInput,
  type GateDecision,
  type GateInput,
  type GatePath,
  type IssueComment,
  type Snapshot,
} from "#core/merge-gate/snapshot.js";

const CASES_DIR = join(import.meta.dirname, "../../fixtures/merge-gate/cases");
const CORE_DIR = join(import.meta.dirname, "../../../core/merge-gate");

interface Expected {
  outcome: GateDecision["outcome"];
  door: GateDecision["door"];
  failed: GateDecision["failed"];
  forced_shadow?: boolean;
  mode?: GateDecision["mode"];
  path?: GatePath;
  fallback_reason?: string | null;
  minutes_remaining?: number | null;
  /** A substring of the failed condition's detail (or of the decision's, when nothing failed). */
  detail?: string;
  /** Every condition's pass or fail, when the case pins them all. */
  results?: Record<string, boolean>;
}

interface Case {
  file: string;
  name: string;
  covers: string[];
  rules?: unknown;
  snapshot?: unknown;
  path?: GatePath;
  now?: string;
  rules_text?: string | null;
  expected: Expected;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Objects merge key by key; arrays, `null` and scalars replace. */
function merge(base: unknown, delta: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(delta)) return structuredClone(delta);
  const out: Record<string, unknown> = structuredClone(base);
  for (const [k, v] of Object.entries(delta)) {
    out[k] = k in out ? merge(out[k], v) : structuredClone(v);
  }
  return out;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(join(CASES_DIR, file), "utf8"));
const base = readJson("_base.json") as { rules: unknown; snapshot: unknown; now: string };
const cases: Case[] = readdirSync(CASES_DIR)
  .filter((f) => f.endsWith(".json") && f !== "_base.json")
  .sort()
  .map((file) => ({ file, ...(readJson(file) as Omit<Case, "file">) }));

/** The whole sequence's input: the raw rules text, the path, the comments with the request. */
function gateInputFor(c: Case): GateInput {
  const merged = merge(base.snapshot, c.snapshot ?? {}) as Snapshot & {
    request: IssueComment | null;
  };
  const { request, ...rest } = merged;
  const rulesText =
    c.rules_text !== undefined
      ? c.rules_text
      : serializeRules(merge(base.rules, c.rules ?? {}) as MergeGateRules);
  return {
    rules_text: rulesText,
    path: c.path ?? "fleet",
    snapshot: { ...rest, comments: request === null ? rest.comments : [...rest.comments, request] },
    now: new Date(c.now ?? base.now),
  };
}

/** A case written for `decide` alone (S-002): it carries none of S-003's inputs. */
const isDecideCase = (c: Case) =>
  c.covers.some((x) => x.startsWith("S-002/")) &&
  c.path === undefined &&
  c.now === undefined &&
  c.rules_text === undefined;

function inputFor(c: Pick<Case, "rules" | "snapshot">): DecideInput {
  const parsed = parseRules(serializeRules(merge(base.rules, c.rules ?? {}) as MergeGateRules));
  if (!parsed.ok) throw new Error(`fixture rules invalid: ${parsed.error}`);
  return {
    rules: parsed.rules,
    snapshot: merge(base.snapshot, c.snapshot ?? {}) as Snapshot,
    now: new Date(base.now),
  };
}

describe("decision fixture set (MU-47)", () => {
  it("has cases, and every case names what it covers and its expected outcome", () => {
    expect(cases.length).toBeGreaterThan(50);
    for (const c of cases) {
      expect(c.name, c.file).toMatch(/^FX-\d+[a-z]?: /);
      expect(Array.isArray(c.covers) && c.covers.length > 0, c.file).toBe(true);
      expect(c.expected, c.file).toHaveProperty("outcome");
      expect(c.expected, c.file).toHaveProperty("door");
      expect(c.expected, c.file).toHaveProperty("failed");
    }
  });

  it("covers every S-002 acceptance criterion", () => {
    const covered = new Set(cases.flatMap((c) => c.covers));
    for (let ac = 1; ac <= 12; ac++) expect(covered, `S-002/AC-${ac}`).toContain(`S-002/AC-${ac}`);
  });

  it("covers the S-003 acceptance criteria decided over a whole pull request", () => {
    const covered = new Set(cases.flatMap((c) => c.covers));
    for (const ac of [1, 2, 4, 5, 6, 7, 8, 9, 10, 12, 13]) {
      expect(covered, `S-003/AC-${ac}`).toContain(`S-003/AC-${ac}`);
    }
  });

  it("every S-003 field a case sets has a known value", () => {
    for (const c of cases) {
      if (c.path !== undefined) expect(["fleet", "fallback"], c.file).toContain(c.path);
      if (c.now !== undefined) expect(Number.isNaN(Date.parse(c.now)), c.file).toBe(false);
    }
  });

  it("the base case merges through the documentation door", () => {
    expect(decide(inputFor({})).outcome).toBe("merge");
    expect(
      decideGate(gateInputFor({ file: "", name: "", covers: [], expected: base as never })).outcome,
    ).toBe("merge");
  });
});

describe("decideGate over the fixture cases (S-002, S-003)", () => {
  it.each(cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const d = decideGate(gateInputFor(c));
    const e = c.expected;
    expect({ outcome: d.outcome, door: d.door, failed: d.failed }).toEqual({
      outcome: e.outcome,
      door: e.door,
      failed: e.failed,
    });
    expect(d.forced_shadow).toBe(e.forced_shadow ?? false);
    expect(d.path).toBe(c.path ?? "fleet");
    if (e.mode !== undefined) expect(d.mode).toBe(e.mode);
    if (e.fallback_reason !== undefined) expect(d.fallback_reason).toBe(e.fallback_reason);
    if (e.minutes_remaining !== undefined) expect(d.minutes_remaining).toBe(e.minutes_remaining);
    if (
      d.path === "fleet" ||
      !["merge", "not-merged", "would-merge", "would-not-merge"].includes(d.outcome)
    ) {
      expect(d.fallback_reason).toBeNull();
    } else {
      expect(d.fallback_reason).toMatch(/^fleet (silent \d+ minutes|error)$/);
    }
    if (e.detail !== undefined) {
      const failed = d.conditions.find((r) => r.name === d.failed);
      expect(failed?.detail ?? d.detail).toContain(e.detail);
    }
    if (e.results !== undefined) {
      expect(Object.fromEntries(d.conditions.map((r) => [r.name, r.pass]))).toEqual(e.results);
    }
  });

  // `decide` alone agrees with the whole sequence on every S-002 case.
  it.each(cases.filter(isDecideCase).map((c) => [c.name, c] as const))(
    "%s: decide alone gives the same decision",
    (_name, c) => {
      const d = decide(inputFor(c));
      const g = decideGate(gateInputFor(c));
      expect({
        outcome: g.outcome,
        door: g.door,
        mode: g.mode,
        forced_shadow: g.forced_shadow,
        failed: g.failed,
        conditions: g.conditions,
        detail: g.detail,
        sha: g.sha,
      }).toEqual(d);
    },
  );

  // MU-44 and S-002 AC-12, for every case.
  it.each(cases.map((c) => [c.name, c] as const))(
    "%s: lists every condition in order and names the first failure",
    (_name, c) => {
      const d = decideGate(gateInputFor(c));
      if (d.outcome === "nothing" || d.outcome === "wait" || d.failed === "rules") {
        expect(d.conditions).toEqual([]);
        return;
      }
      expect(d.conditions.map((r) => r.name)).toEqual([...CONDITION_ORDER]);
      expect(d.failed).toBe(d.conditions.find((r) => !r.pass)?.name ?? null);
      for (const r of d.conditions) expect(r.detail.length, r.name).toBeGreaterThan(0);
      expect(d.sha).toBe(gateInputFor(c).snapshot.pull_request.head_sha);
      const shadow = d.mode === "shadow";
      if (d.door !== "none") {
        expect(d.outcome).toBe(
          d.failed === null
            ? shadow
              ? "would-merge"
              : "merge"
            : shadow
              ? "would-not-merge"
              : "not-merged",
        );
      }
    },
  );
});

describe("door selection limits (D-47, S-002 AC-3)", () => {
  const rules = inputFor({}).rules;
  const snapshotWith = (count: number, changed = count): Snapshot => {
    const s = inputFor({}).snapshot;
    s.files = Array.from({ length: count }, (_, i) => ({ filename: `docs/f${i}.md` }));
    s.pull_request.changed_files = changed;
    return s;
  };

  it("2,999 documentation files get the documentation door", () => {
    expect(selectDoor(rules, snapshotWith(2999))).toEqual({ door: "documentation" });
  });

  it("3,000 documentation files get no door", () => {
    expect(selectDoor(rules, snapshotWith(3000)).door).toBe("none");
  });

  it("a rename checks both paths: the old path alone can send it to no door", () => {
    const s = snapshotWith(1);
    s.files = [{ filename: "docs/a.md", previous_filename: "infra/a.md" }];
    expect(selectDoor(rules, s)).toMatchObject({
      door: "none",
      detail: expect.stringContaining("infra/a.md"),
    });
  });

  it("the floor wins at any depth even with include matching", () => {
    const s = snapshotWith(1);
    s.files = [{ filename: "workstream/AGENTS.md" }];
    expect(selectDoor(rules, s).door).toBe("none");
  });
});

// MU-46, PRD AC-17 under D-55 (and D-48 for a rules refusal): every fleet case run again
// as the fallback, past the threshold. Documentation-door and pre-door cases give the same
// outcome and condition; standard-door and no-door cases give nothing and no comment; an
// invalid rules file is printed by the fallback, not posted.
describe("BR-5 sweep: the fallback against the fleet (MU-46, D-55)", () => {
  const fleetCases = cases.filter((c) => c.path === undefined);

  it.each(fleetCases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const fleetInput = gateInputFor(c);
    const fleet = decideGate(fleetInput);
    const created = fleetInput.snapshot.comments.map((x) => Date.parse(x.created_at));
    const late = new Date(Math.max(Date.parse(base.now), ...created) + 1441 * 60_000);
    const fallback = decideGate({ ...fleetInput, path: "fallback", now: late });
    expect(fallback.path).toBe("fallback");
    if (fleet.failed === "rules") {
      // A rules refusal, `fleet_app: null` included, is printed by the fallback (D-48, D-66).
      expect({ outcome: fallback.outcome, failed: fallback.failed }).toEqual({
        outcome: "nothing",
        failed: "rules",
      });
    } else if (fleet.door === "standard" || fleet.door === "none") {
      expect(fallback.outcome).toBe("nothing");
      if (fleet.outcome !== "nothing")
        expect(fallback.detail).toBe("no door for the local fallback");
    } else {
      expect({ outcome: fallback.outcome, failed: fallback.failed, door: fallback.door }).toEqual({
        outcome: fleet.outcome,
        failed: fleet.failed,
        door: fleet.door,
      });
    }
    expect(fallback.outcome).not.toBe("wait");
  });
});

describe("purity (MU-45, S-002 business rule)", () => {
  afterEach(() => vi.useRealTimers());

  it("the decision layer imports no I/O module and reads no clock", () => {
    for (const file of [
      "doors.ts",
      "conditions.ts",
      "decide.ts",
      "snapshot.ts",
      "request.ts",
      "comment.ts",
      "path-rules.ts",
      "score.ts",
    ]) {
      const text = readFileSync(join(CORE_DIR, file), "utf8");
      expect(text, file).not.toMatch(/from "node:(child_process|fs|fs\/promises|net|http|https)"/);
      expect(text, file).not.toMatch(/Date\.now\(|new Date\(\s*\)/);
      expect(text, file).not.toMatch(/process\.(env|hrtime)/);
    }
  });

  it("the same input gives the same decision, whatever the system clock says", () => {
    const c = cases.find((x) => x.name.startsWith("FX-57:"))!;
    const first = decide(inputFor(c));
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2099-01-01T00:00:00Z"));
    expect(decide(inputFor(c))).toEqual(first);
  });

  it("decideGate gives the same answer whatever the system clock says (MU-43)", () => {
    const c = cases.find((x) => x.name.startsWith("FX-65:"))!;
    const first = decideGate(gateInputFor(c));
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2099-01-01T00:00:00Z"));
    expect(decideGate(gateInputFor(c))).toEqual(first);
  });

  it("decideGate does not modify its input", () => {
    const input = gateInputFor(cases.find((x) => x.name.startsWith("FX-80:"))!);
    const copy = structuredClone(input);
    decideGate(input);
    expect(input).toEqual(copy);
  });

  it("decide does not modify its input", () => {
    const input = inputFor(cases.find((x) => x.name.startsWith("FX-45:"))!);
    const copy = structuredClone(input);
    decide(input);
    expect(input).toEqual(copy);
  });
});

// S-004: the snapshot layer runs the steps before the door first, on comments
// alone, and reads files, checks and the hold only when they reach the door.
describe("decidePreDoor agrees with decideGate (S-004)", () => {
  it.each(cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const g = gateInputFor(c);
    const pre = decidePreDoor({
      rules_text: g.rules_text,
      path: g.path,
      comments: g.snapshot.comments,
      permissions: g.snapshot.permissions,
      sha: g.snapshot.pull_request.head_sha,
      now: g.now,
    });
    const whole = decideGate(g);
    if (pre.kind === "stop") {
      expect(pre.decision).toEqual(whole);
    } else {
      expect(whole.request?.id).toBe(pre.request.id);
      expect(whole.door).not.toBeNull();
    }
  });
});
