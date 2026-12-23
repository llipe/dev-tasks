/**
 * S-002 (#373): randomized tactics RT-1 and RT-3 of
 * `workstream/test-plan-merge-gate-release-1.md`, plus security negatives on
 * the decision layer that the fixture set does not pin (the decision decides
 * auto-merge, so every trust and fail-closed edge is asserted here).
 *
 * S-003 (#374): RT-5 (gate comment render and parse), RT-6 (the `/merge`
 * grammar against a reference written here) and RT-8 (fallback timing). The
 * request-selection path is not generated in RT-3; the fixture cases and the
 * BR-5 sweep in `decide.test.ts` cover it.
 *
 * Seeds come from `MIGRATE_SEED` (the shared in-house PRNG helper); every
 * failure message prints the seed and the iteration.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decide } from "#core/merge-gate/decide.js";
import { selectDoor } from "#core/merge-gate/doors.js";
import { reviewerVerdict } from "#core/merge-gate/conditions.js";
import {
  GATE_OUTCOMES,
  parseGateComment,
  renderGateComment,
  type GateMarker,
} from "#core/merge-gate/comment.js";
import { routeRequest } from "#core/merge-gate/path-rules.js";
import { classifyMergeComment, requestedSha, selectRequest } from "#core/merge-gate/request.js";
import { matchPattern } from "#core/merge-gate/patterns.js";
import { FLOOR, type MergeGateRules, type DoorMode } from "#core/merge-gate/rules.js";
import {
  CONDITION_ORDER,
  type ChangedFile,
  type DoorConditionName,
  type IssueComment,
  type Snapshot,
} from "#core/merge-gate/snapshot.js";
import { prng, seedFromEnv } from "../migrate-projects/helpers/prng.js";

const BASE = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../fixtures/merge-gate/cases/_base.json"), "utf8"),
) as { rules: MergeGateRules; snapshot: Snapshot; now: string };

const HEAD = BASE.snapshot.pull_request.head_sha;
const NOW = new Date(BASE.now);
const rulesOf = (): MergeGateRules => structuredClone(BASE.rules);
const snapshotOf = (): Snapshot => structuredClone(BASE.snapshot);

function verdictComment(
  id: number,
  verdict: "clear" | "blocking",
  opts: { login?: string; sha?: string; at?: string; marker?: string; header?: string } = {},
): IssueComment {
  const marker =
    opts.marker ??
    `<!-- code-review-agent:v1 run=6f1c2b8e-0a4d-4c51-9f3e-2b7a9d0c1e55 sha=${opts.sha ?? HEAD} -->`;
  const header = opts.header ?? `## Code review: **${verdict}** · \`${HEAD.slice(0, 7)}\``;
  return {
    id,
    user: { login: opts.login ?? "code-review-agent[bot]" },
    body: `${marker}\n${header}\n\nNo findings.`,
    created_at: opts.at ?? `2026-12-20T11:${String(id % 60).padStart(2, "0")}:00Z`,
  };
}

/** A snapshot whose files take the standard door and whose review passes. */
function standardSnapshot(): Snapshot {
  const s = snapshotOf();
  s.files = [{ filename: "src/a.ts" }];
  s.pull_request.changed_files = 1;
  s.comments = [verdictComment(1, "clear")];
  return s;
}

const decideWith = (snapshot: Snapshot, rules = rulesOf()) => decide({ rules, snapshot, now: NOW });

// ---------------------------------------------------------------------------
// RT-1: door selection against a reference oracle.
// ---------------------------------------------------------------------------

const SEGMENTS = [
  "docs",
  "workstream",
  "runbooks",
  "adr",
  ".claude",
  ".Github",
  "src",
  "migrations",
  "infra",
  "Docs",
  "CLAUDE.md",
  "agents.md",
  "guide.md",
  "CHANGELOG.md",
  "tech.md",
];

/** Oracle written from §8.3 and D-45/D-47/D-62, independent of `doors.ts`. */
function oracleDoor(rules: MergeGateRules, files: ChangedFile[], changed: number): string {
  const distinct = new Set(files.map((f) => f.filename)).size; // D-62
  if (changed === 0 || changed >= 3000 || distinct !== changed) {
    return "none";
  }
  const paths = files.flatMap((f) =>
    f.previous_filename && f.previous_filename !== f.filename
      ? [f.filename, f.previous_filename]
      : [f.filename],
  );
  const outside = (p: string) =>
    [...FLOOR, ...rules.always_outside].some((pat) => matchPattern(pat, p, { ignoreCase: true }));
  if (paths.some(outside)) return "none";
  const inside = (p: string) =>
    rules.doors.documentation.include.some((pat) => matchPattern(pat, p, { ignoreCase: false }));
  return paths.every(inside) ? "documentation" : "standard";
}

describe("RT-1: door selection properties (S-002 AC-1 to AC-3)", () => {
  const seed = seedFromEnv(373_001);
  const label = (n: number) => `seed ${seed} iteration ${n} (MIGRATE_SEED=${seed} to replay)`;
  const rules = rulesOf();
  const r = prng(seed);
  const randomPath = () =>
    Array.from({ length: r.int(1, 4) }, () => r.pick(SEGMENTS)).join("/") +
    (r.bool(0.3) ? ".md" : "");
  const randomFiles = (): ChangedFile[] =>
    Array.from({ length: r.int(0, 40) }, () =>
      r.bool(0.2)
        ? { filename: randomPath(), previous_filename: randomPath() }
        : { filename: randomPath() },
    );
  const door = (files: ChangedFile[], changed = files.length) => {
    const s = snapshotOf();
    s.files = files;
    s.pull_request.changed_files = changed;
    return selectDoor(rules, s).door;
  };

  it("2,000 random file sets: oracle, order, absorption, renames, documentation only when all inside", () => {
    for (let n = 0; n < 2000; n++) {
      const files = randomFiles();
      const got = door(files);
      const ctx = `${label(n)}: ${JSON.stringify(files)}`;
      // (a) reference oracle
      expect(got, ctx).toBe(oracleDoor(rules, files, files.length));
      // (b) order does not matter
      expect(door(r.shuffle(files)), ctx).toBe(got);
      // (c) a non-empty no-door set stays no-door when a file is added
      if (got === "none" && files.length > 0) {
        expect(door([...files, { filename: randomPath() }]), ctx).toBe("none");
      }
      // (d) a rename equals adding both of its paths
      const renamed = files.filter((f) => f.previous_filename !== undefined);
      if (renamed.length > 0) {
        const split = files.flatMap((f) =>
          f.previous_filename !== undefined
            ? [{ filename: f.filename }, { filename: f.previous_filename }]
            : [f],
        );
        // Only when splitting adds no duplicate name: D-62 counts distinct names.
        if (new Set(split.map((f) => f.filename)).size === split.length) {
          expect(door(split), ctx).toBe(got);
        }
      }
      // (e) documentation only if every path is inside include and none is outside
      if (got === "documentation") {
        for (const f of files) {
          for (const p of [f.filename, f.previous_filename].filter((x) => x !== undefined)) {
            expect(
              rules.doors.documentation.include.some((pat) =>
                matchPattern(pat, p, { ignoreCase: false }),
              ),
              `${ctx}: ${p}`,
            ).toBe(true);
          }
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------
// RT-3: conditions toggled independently, modes and doors random.
// ---------------------------------------------------------------------------

type Breaker = (s: Snapshot, rules: MergeGateRules, r: ReturnType<typeof prng>) => void;

const BREAK: Record<Exclude<DoorConditionName, "files">, Breaker[]> = {
  state: [
    (s) => (s.pull_request.draft = true),
    (s) => (s.pull_request.state = "closed"),
    (s) => (s.pull_request.merged = true),
    (s) => (s.pull_request.base = "develop"),
    (s) => (s.pull_request.mergeable = false),
    (s) => (s.pull_request.mergeable = null),
  ],
  checks: [
    (s, _r, r) => {
      const pages = r.int(1, 3);
      s.check_run_pages = Array.from({ length: pages }, () => [
        { name: "ok", status: "completed", conclusion: "success" },
      ]);
      s.check_run_pages[r.int(0, pages - 1)].push({
        name: "bad",
        status: "completed",
        conclusion: r.pick(["failure", "cancelled", "timed_out", "action_required", "stale"]),
      });
    },
    (s, _r, r) =>
      s.check_run_pages.push([
        { name: "slow", status: r.pick(["queued", "in_progress"]), conclusion: null },
      ]),
    (s, _r, r) =>
      (s.status_pages = [[], [{ context: "ci", state: r.pick(["pending", "failure", "error"]) }]]),
  ],
  review: [(s) => s.comments.push(verdictComment(59, "blocking", { at: "2026-12-20T11:59:00Z" }))],
  hold: [
    (_s, rules) => (rules.merge_hold_issue = null),
    (s) => (s.hold = "unreadable"),
    (s) => (s.hold = { state: "open", labels: ["merge-hold"] }),
  ],
  request: [
    (s) => (s.request.body = "/merge 0000000"),
    (s) => (s.request.body = "/merge"),
    (s) => (s.request.body = "/merge 4f9c2e7 please"),
  ],
};

const DOOR_FILES: Record<"documentation" | "standard" | "none", ChangedFile[]> = {
  documentation: [{ filename: "docs/guide.md" }, { filename: "CHANGELOG.md" }],
  standard: [{ filename: "docs/guide.md" }, { filename: "src/a.ts" }],
  none: [{ filename: "docs/guide.md" }, { filename: "infra/main.tf" }],
};

describe("RT-3: decision properties over independent condition toggles (S-002 AC-4, AC-9 to AC-12)", () => {
  const seed = seedFromEnv(373_003);
  const MODES: DoorMode[] = ["off", "shadow", "on"];

  it("3,000 random snapshots", () => {
    const r = prng(seed);
    for (let n = 0; n < 3000; n++) {
      const rules = rulesOf();
      const s = snapshotOf();
      const door = r.pick(["documentation", "standard", "none"] as const);
      s.files = structuredClone(DOOR_FILES[door]);
      s.pull_request.changed_files = s.files.length;
      s.comments = [verdictComment(1, "clear", { at: "2026-12-20T11:01:00Z" })];
      rules.doors.documentation.mode = r.pick(MODES);
      rules.doors.standard.mode = r.pick(MODES);
      const broken = new Set<DoorConditionName>();
      if (door === "none") broken.add("files");
      for (const name of Object.keys(BREAK) as (keyof typeof BREAK)[]) {
        if (r.bool(0.3)) {
          r.pick(BREAK[name])(s, rules, r);
          broken.add(name);
        }
      }
      const ctx = `seed ${seed} iteration ${n}: ${JSON.stringify({ door, modes: rules.doors, broken: [...broken] })}`;
      const before = structuredClone(s);
      const d = decideWith(s, rules);
      const anyOn = rules.doors.documentation.mode !== "off" || rules.doors.standard.mode !== "off";
      const doorOff = door !== "none" && rules.doors[door].mode === "off";

      // (c) `off` never produces a comment-bearing outcome
      if (doorOff || (door === "none" && !anyOn)) {
        expect(d.outcome, ctx).toBe("nothing");
        expect(d.conditions, ctx).toEqual([]);
        continue;
      }
      expect(d.door, ctx).toBe(door);
      // every result matches its toggle
      expect(Object.fromEntries(d.conditions.map((c) => [c.name, c.pass])), ctx).toEqual(
        Object.fromEntries(CONDITION_ORDER.map((c) => [c, !broken.has(c)])),
      );
      // (d) the named failure is the first failing in the fixed order
      expect(d.failed, ctx).toBe(CONDITION_ORDER.find((c) => broken.has(c)) ?? null);
      // (a) merge only when every condition passes, mode on, documentation door
      if (d.outcome === "merge") {
        expect(broken.size, ctx).toBe(0);
        expect(door, ctx).toBe("documentation");
        expect(rules.doors.documentation.mode, ctx).toBe("on");
      }
      // (b) the standard door never merges in release 1
      if (door === "standard") {
        expect(d.outcome, ctx).not.toBe("merge");
        expect(d.mode, ctx).toBe("shadow");
        expect(d.forced_shadow, ctx).toBe(rules.doors.standard.mode === "on");
      }
      // (e) breaking one more passing condition never produces a merge
      const passing = (Object.keys(BREAK) as (keyof typeof BREAK)[]).filter((c) => !broken.has(c));
      if (passing.length > 0) {
        const extra = structuredClone(before);
        const extraRules = structuredClone(rules);
        r.pick(BREAK[r.pick(passing)])(extra, extraRules, r);
        expect(decideWith(extra, extraRules).outcome, ctx).not.toBe("merge");
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Security negatives (auto-merge trust edges) not pinned by the fixture set.
// ---------------------------------------------------------------------------

describe("review trust negatives (D-49, D-51)", () => {
  it.each([
    ["a user whose login equals reviewer_app without [bot]", { login: "code-review-agent" }],
    ["a bot login in another case", { login: "Code-Review-Agent[bot]" }],
    ["a look-alike bot", { login: "code-review-agent-x[bot]" }],
    ["a marker for another commit", { sha: "0".repeat(40) }],
    ["a 40-hex prefix of a 64-hex head", { sha: HEAD }],
    [
      "a marker with text before it",
      { marker: `> <!-- code-review-agent:v1 run=r sha=${HEAD} -->` },
    ],
    ["a marker of another version", { marker: `<!-- code-review-agent:v2 run=r sha=${HEAD} -->` }],
    ["a header with a trailing suffix", { header: "## Code review: **clear**ish" }],
    ["a header without bold", { header: "## Code review: clear" }],
  ] as const)("a clear verdict from %s does not pass the standard door", (name, opts) => {
    const s = standardSnapshot();
    if (name.startsWith("a 40-hex prefix")) {
      s.pull_request.head_sha = HEAD + "a".repeat(24);
      s.request.body = `/merge ${HEAD.slice(0, 7)}`;
    }
    s.comments = [verdictComment(1, "clear", opts)];
    const d = decideWith(s);
    expect(d.failed).toBe("review");
    expect(d.outcome).toBe("would-not-merge");
  });

  it("a newer forged clear from a user does not override a trusted blocking verdict", () => {
    const s = standardSnapshot();
    s.comments = [
      verdictComment(1, "blocking", { at: "2026-12-20T11:00:00Z" }),
      verdictComment(2, "clear", { at: "2026-12-20T11:30:00Z", login: "mallory" }),
      verdictComment(3, "clear", { at: "2026-12-20T11:31:00Z", login: "other-app[bot]" }),
    ];
    expect(decideWith(s).failed).toBe("review");
  });

  it("a newer trusted clear at an earlier commit does not override blocking at head", () => {
    const s = standardSnapshot();
    s.comments = [
      verdictComment(1, "blocking", { at: "2026-12-20T11:00:00Z" }),
      verdictComment(2, "clear", { at: "2026-12-20T11:30:00Z", sha: "1".repeat(40) }),
    ];
    expect(decideWith(s).failed).toBe("review");
  });

  it("a trusted blocking verdict at head refuses the documentation door in on", () => {
    const s = snapshotOf();
    s.comments = [verdictComment(1, "blocking")];
    const d = decideWith(s);
    expect(d).toMatchObject({ outcome: "not-merged", door: "documentation", failed: "review" });
  });

  it("two verdicts in the same second: the higher comment id is newest", () => {
    const s = standardSnapshot();
    const at = "2026-12-20T11:00:00Z";
    s.comments = [verdictComment(5, "blocking", { at }), verdictComment(4, "clear", { at })];
    expect(decideWith(s).failed).toBe("review");
    s.comments = [verdictComment(4, "blocking", { at }), verdictComment(5, "clear", { at })];
    expect(decideWith(s).failed).toBeNull();
  });

  it.each([
    ["**Blocking**", "## Code review: **Blocking** · `4f9c2e7`"],
    ["a suffix", "## Code review: **clear**ish"],
    ["no header", "Review in progress"],
  ])(
    "D-60: a trusted marked comment at head with %s fails review on the documentation door",
    (_n, header) => {
      const s = snapshotOf();
      s.comments = [verdictComment(1, "clear", { header })];
      expect(decideWith(s)).toMatchObject({
        outcome: "not-merged",
        door: "documentation",
        failed: "review",
      });
      expect(reviewerVerdict(s.comments[0], "code-review-agent")?.verdict).toBe("unrecognised");
    },
  );

  it("a marker sha in upper case still names the head commit", () => {
    const v = reviewerVerdict(
      verdictComment(1, "clear", { sha: HEAD.toUpperCase() }),
      "code-review-agent",
    );
    expect(v).toEqual({ sha: HEAD, verdict: "clear" });
  });
});

describe("checks fail closed (§8.4, D-50)", () => {
  it.each([
    [
      "a completed run without a conclusion",
      [[{ name: "x", status: "completed", conclusion: null }]],
      [[]],
    ],
    [
      "a run in a status GitHub adds later",
      [[{ name: "x", status: "waiting", conclusion: null }]],
      [[]],
    ],
    [
      "a conclusion GitHub adds later",
      [[{ name: "x", status: "completed", conclusion: "startup_failure" }]],
      [[]],
    ],
    [
      "a failure on page 3 after an empty page",
      [
        [{ name: "a", status: "completed", conclusion: "success" }],
        [],
        [{ name: "z", status: "completed", conclusion: "failure" }],
      ],
      [[]],
    ],
    ["a commit status in an unknown state", [[]], [[{ context: "ci", state: "unknown" }]]],
    [
      "a green check run with a failing status",
      [[{ name: "a", status: "completed", conclusion: "success" }]],
      [[{ context: "ci", state: "success" }], [{ context: "deploy", state: "failure" }]],
    ],
  ])("%s fails checks", (_n, runs, statuses) => {
    const s = snapshotOf();
    s.check_run_pages = runs as Snapshot["check_run_pages"];
    s.status_pages = statuses as Snapshot["status_pages"];
    expect(decideWith(s)).toMatchObject({ outcome: "not-merged", failed: "checks" });
  });
});

describe("state and hold fail closed", () => {
  it("merged and closed together names the merge", () => {
    const s = snapshotOf();
    s.pull_request.merged = true;
    s.pull_request.state = "closed";
    const d = decideWith(s);
    expect(d.failed).toBe("state");
    expect(d.conditions.find((c) => c.name === "state")?.detail).toContain("already merged");
  });

  it("a hold issue configured but not read is an active hold", () => {
    const s = snapshotOf();
    s.hold = null;
    expect(decideWith(s)).toMatchObject({ outcome: "not-merged", failed: "hold" });
  });

  it("an upper-case label among others is an active hold", () => {
    const s = snapshotOf();
    s.hold = { state: "open", labels: ["pinned", "MERGE-HOLD"] };
    expect(decideWith(s).failed).toBe("hold");
  });

  it("a label that only contains merge-hold is no hold", () => {
    const s = snapshotOf();
    s.hold = { state: "open", labels: ["no-merge-hold"] };
    expect(decideWith(s).outcome).toBe("merge");
  });
});

describe("request form (§5.2, D-58)", () => {
  const sha256 = HEAD + "b".repeat(24);
  it.each([
    ["/merge 0000000", HEAD, false],
    [`/merge ${HEAD}a`, HEAD, false],
    [`/merge ${sha256}`, sha256, true],
    [`/merge ${sha256}c`, sha256, false],
    ["/merge\t4f9c2e7", HEAD, true],
    ["/merge 4f9c2e7\u200b", HEAD, false],
    ["> /merge 4f9c2e7", HEAD, false],
    ["/MERGE 4f9c2e7", HEAD, true],
    ["/Merge 4F9C2E7", HEAD, true],
    ["/merge 4f9c2e", HEAD, false],
    ["/merge 4f9c2e7\n/merge 4f9c2e7", HEAD, false],
  ])("%j against its head: request passes is %s", (body, head, ok) => {
    const s = snapshotOf();
    s.pull_request.head_sha = head;
    s.request.body = body;
    const d = decideWith(s);
    expect(d.conditions.find((c) => c.name === "request")?.pass, body).toBe(ok);
    expect(d.outcome === "merge", body).toBe(ok);
  });
});

describe("door selection fail-closed edges (D-45, D-47)", () => {
  const doorOf = (files: ChangedFile[], changed = files.length) => {
    const s = snapshotOf();
    s.files = files;
    s.pull_request.changed_files = changed;
    return selectDoor(rulesOf(), s);
  };

  it("a file list longer than changed_files gives no door", () => {
    expect(doorOf([{ filename: "docs/a.md" }, { filename: "docs/b.md" }], 1).door).toBe("none");
  });

  it("a rename out of a floor directory gives no door", () => {
    expect(
      doorOf([{ filename: "docs/ci.yml", previous_filename: ".github/workflows/ci.yml" }]),
    ).toMatchObject({
      door: "none",
      detail: expect.stringContaining(".github/workflows/ci.yml"),
    });
  });

  it("a rename whose old name equals its new name is one path", () => {
    expect(doorOf([{ filename: "docs/a.md", previous_filename: "docs/a.md" }]).door).toBe(
      "documentation",
    );
  });

  it("include is case-sensitive, always_outside is not", () => {
    expect(doorOf([{ filename: "DOCS/guide.md" }]).door).toBe("standard");
    expect(doorOf([{ filename: "Infra/main.tf" }]).door).toBe("none");
    expect(doorOf([{ filename: "docs/RUNBOOKS/x.md" }]).door).toBe("none");
  });

  it("the documentation door cannot be opened onto the floor by include", () => {
    const rules = rulesOf();
    rules.doors.documentation.include = ["**"];
    rules.always_outside = [];
    for (const p of [
      "CLAUDE.md",
      "AGENTS.md",
      ".github/x.yml",
      ".dev-tasks/merge-gate.json",
      "a/.kiro/b",
    ]) {
      const s = snapshotOf();
      s.files = [{ filename: p }];
      s.pull_request.changed_files = 1;
      expect(selectDoor(rules, s).door, p).toBe("none");
      expect(decide({ rules, snapshot: s, now: NOW }).outcome, p).toBe("no-door");
    }
  });

  it("a standard door set to on with every condition passing never merges", () => {
    const rules = rulesOf();
    rules.doors.standard.mode = "on";
    const d = decideWith(standardSnapshot(), rules);
    expect(d).toMatchObject({
      outcome: "would-merge",
      mode: "shadow",
      forced_shadow: true,
      failed: null,
    });
  });
});

// ---------------------------------------------------------------------------
// RT-6 (S-003 AC-1, AC-2, AC-12): the `/merge` grammar against a reference.
// ---------------------------------------------------------------------------

/** Reference reading of a first line (§5.2, §5.4), written without the production regexes. */
/** ASCII letters only are folded (D-68): no Unicode look-alike folds to a keyword letter. */
const asciiLower = (s: string) =>
  s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

function refClassify(line: string): "request" | "note" | "ignored" | null {
  if (asciiLower(line.slice(0, 6)) !== "/merge") return null;
  const rest = line.slice("/merge".length);
  if (rest !== "" && rest[0] !== " " && rest[0] !== "\t") return null;
  let i = 0;
  while (rest[i] === " " || rest[i] === "\t") i++;
  const body = rest.slice(i);
  for (const kw of ["miss", "unrelated"]) {
    const head = asciiLower(body.slice(0, kw.length));
    const next = body[kw.length];
    if (head === kw && (next === undefined || next === " " || next === "\t")) {
      return body.slice(kw.length).trim() === "" ? "ignored" : "note";
    }
  }
  return "request";
}

/** Reference well-formedness (§5.2): `/merge`, spaces or tabs, 7 to 64 hex, nothing else. */
function refSha(body: string): string | null {
  const t = body.trim();
  if (asciiLower(t.slice(0, 6)) !== "/merge") return null;
  const r = t.slice("/merge".length);
  if (r === "" || (r[0] !== " " && r[0] !== "\t")) return null;
  const h = r.replace(/^[ \t]+/, "");
  if (h.length < 7 || h.length > 64) return null;
  for (const ch of h) if (!"0123456789abcdefABCDEF".includes(ch)) return null;
  return h.toLowerCase();
}

describe("RT-6: the /merge grammar (S-003 AC-1, AC-2, AC-12)", () => {
  const seed = seedFromEnv(374_006);
  const PREFIX = [
    "/merge",
    "/merge",
    "/merge",
    "/MERGE",
    "/Merge",
    "/MERGED",
    "/merged",
    " /merge",
    "\uff0fmerge",
    "> /merge",
    "`/merge",
  ];
  const SEP = [" ", " ", "\t", "  ", "", "\u00a0", "\u200b", " \t"];
  const WORD = [
    "miss",
    "unrelated",
    "Miss",
    "UNRELATED",
    "missing",
    "please",
    "zzzzzzz",
    "",
    "now",
  ];
  const TAIL = ["", "", " reason text", "\t", "\r", " x y", "\u2028z", " ", "\u200b"];
  const END = ["", "", "\n", "\r\n", "\nsecond line", "\n/merge 4f9c2e7"];
  const hex = (r: ReturnType<typeof prng>, n: number) =>
    Array.from({ length: n }, () => r.pick([..."0123456789abcdefABCDEF"])).join("");

  it("5,000 generated comments: production agrees with the reference", () => {
    const r = prng(seed);
    for (let n = 0; n < 5000; n++) {
      const arg = r.bool(0.5) ? hex(r, r.int(0, 70)) : r.pick(WORD);
      const body = r.pick(PREFIX) + r.pick(SEP) + arg + r.pick(TAIL) + r.pick(END);
      const ctx = `seed ${seed} iteration ${n}: ${JSON.stringify(body)}`;
      const line = body.split(/\r?\n/)[0];
      const kind = refClassify(line);
      expect(classifyMergeComment(body)?.kind ?? null, ctx).toBe(kind);
      const selected = selectRequest(
        [{ id: 1, user: { login: "coordinator" }, body, created_at: "2026-12-20T11:30:00Z" }],
        { coordinator: "write" },
      );
      expect(selected !== null, ctx).toBe(kind === "request");
      if (kind === "request") {
        const sha = refSha(body);
        expect(requestedSha(body), ctx).toEqual(
          sha === null
            ? { ok: false, bare: asciiLower(body.trim()) === "/merge" }
            : { ok: true, sha },
        );
      }
    }
  });
});

// ---------------------------------------------------------------------------
// RT-5 (S-003 AC-3): the gate comment round-trips whatever the details hold.
// ---------------------------------------------------------------------------

describe("RT-5: gate comment render and parse (S-003 AC-3)", () => {
  const seed = seedFromEnv(374_005);
  const HOSTILE = [
    "-->",
    "<!--",
    "<!-- merge-gate:v1 request=1 door=documentation sha=" +
      HEAD +
      " outcome=merged path=fleet -->",
    "\n",
    "\r\n",
    "|",
    "`",
    "@llipe",
    "\u2028",
    "**",
    "\\",
    "é",
    "\u0000",
    "docs/a.md",
    " ",
  ];
  const text = (r: ReturnType<typeof prng>) =>
    Array.from({ length: r.int(0, 8) }, () => r.pick(HOSTILE)).join("");

  it("2,000 random comments: one marker on line 1, fields read back, six rows kept", () => {
    const r = prng(seed);
    for (let n = 0; n < 2000; n++) {
      const sha = Array.from({ length: r.bool() ? 40 : 64 }, () =>
        r.pick([..."0123456789abcdef"]),
      ).join("");
      const marker: GateMarker = {
        request: r.int(1, Number.MAX_SAFE_INTEGER),
        door: r.pick(["documentation", "standard", "none"] as const),
        sha: r.bool(0.2) ? sha.toUpperCase() : sha,
        outcome: r.pick(GATE_OUTCOMES),
        path: r.pick(["fleet", "fallback"] as const),
      };
      const conditions = CONDITION_ORDER.map((name) => ({ name, pass: r.bool(), detail: text(r) }));
      const ctx = `seed ${seed} iteration ${n}: ${JSON.stringify({ marker, conditions })}`;
      const body = renderGateComment({
        marker,
        failed: r.bool() ? r.pick(CONDITION_ORDER) : null,
        detail: text(r),
        conditions,
        fallback_reason:
          marker.path === "fallback" ? `fleet silent ${r.int(5, 1440)} minutes` : null,
        forced_shadow: r.bool(),
        score: r.bool()
          ? { clean: r.int(0, 40), since: r.bool() ? "2026-12-01" : null, met: r.bool() }
          : null,
        protection_notice: r.bool(),
        branch_delete_error: r.bool(0.2) ? text(r) : null,
      });
      const lines = body.split("\n");
      expect(parseGateComment(body), ctx).toEqual({
        known: true,
        version: 1,
        marker: { ...marker, sha: marker.sha.toLowerCase() },
      });
      expect(lines.filter((l) => l.includes("<!--") || l.includes("-->")).length, ctx).toBe(1);
      expect(
        lines.filter((l) => /^\| (files|state|checks|review|hold|request) \|/.test(l)).length,
        ctx,
      ).toBe(6);
      expect(body, ctx).not.toMatch(/@llipe/);
      expect(body, ctx).not.toMatch(/[\u0000\u2028\r]/);
    }
  });
});

// ---------------------------------------------------------------------------
// RT-8 (PRD AC-14, S-003 AC-7): fallback timing.
// ---------------------------------------------------------------------------

describe("RT-8: fallback timing (PRD AC-14, S-003 AC-7, D-58)", () => {
  const seed = seedFromEnv(374_008);
  const created = "2026-12-20T11:30:00Z";
  const request = {
    id: 9001,
    user: { login: "coordinator" },
    body: "/merge 4f9c2e7",
    created_at: created,
  };
  const routeAt = (path: "fleet" | "fallback", seconds: number, threshold: number) =>
    routeRequest({
      path,
      request,
      comments: [request],
      permissions: { coordinator: "write" },
      fleet_app: "dev-tasks-fleet",
      fleet_silence_minutes: threshold,
      now: new Date(Date.parse(created) + seconds * 1000),
    });

  it("2,000 ages and thresholds: wait exactly below the threshold, remaining non-increasing", () => {
    const r = prng(seed);
    for (let n = 0; n < 2000; n++) {
      const threshold = r.int(5, 120);
      const a = r.int(0, 180 * 60);
      const b = r.int(a, 180 * 60);
      const ctx = `seed ${seed} iteration ${n}: threshold ${threshold}, ages ${a}s and ${b}s`;
      const first = routeAt("fallback", a, threshold);
      const later = routeAt("fallback", b, threshold);
      expect(first.action, ctx).toBe(a < threshold * 60 ? "wait" : "evaluate");
      if (first.action === "wait") {
        expect(first.minutes_remaining, ctx).toBe(Math.ceil((threshold * 60 - a) / 60));
        expect(first.minutes_remaining, ctx).toBeGreaterThanOrEqual(1);
        expect(first.minutes_remaining, ctx).toBeLessThanOrEqual(threshold);
        if (later.action === "wait") {
          expect(later.minutes_remaining, ctx).toBeLessThanOrEqual(first.minutes_remaining);
        }
      } else {
        expect(later.action, ctx).toBe("evaluate");
      }
      expect(routeAt("fleet", a, threshold).action, ctx).toBe("evaluate");
    }
  });
});
