/**
 * S-001 AC-3, AC-5, AC-6 (D-38, D-45, D-46, D-51): parsing and validating
 * `.dev-tasks/merge-gate.json`, and the built-in floor. MU-1 to MU-12,
 * MU-21, MU-22 and RT-7 of `workstream/test-plan-merge-gate-release-1.md`,
 * updated to the decided results of its "Resolutions (v1.1)" table.
 */
import { describe, it, expect } from "vitest";
import {
  DEFAULT_RULES,
  FLOOR,
  RULES_FILE_PATH,
  outsidePattern,
  parseRules,
  serializeRules,
  type MergeGateRules,
} from "#core/merge-gate/rules.js";
import { prng, seedFromEnv } from "../migrate-projects/helpers/prng.js";

/** Specification §5.1, written here by hand (MU-1), never generated from the code. */
const SPEC_TEXT = `{
  "version": 1,
  "doors": {
    "documentation": {
      "mode": "off",
      "include": ["docs/**", "workstream/**", "CHANGELOG.md", "**/CHANGELOG.md"]
    },
    "standard": { "mode": "off" }
  },
  "always_outside": [
    "docs/runbooks/**",
    "docs/adr/**",
    "docs/tech.md",
    "docs/product.md",
    "DESIGN.md",
    "TESTING.md",
    "infra/**",
    "**/migrations/**"
  ],
  "fleet_silence_minutes": 30,
  "merge_hold_issue": null,
  "fleet_app": null,
  "reviewer_app": null
}`;

/** A fresh, mutable copy of the §5.1 object. */
function base(): Record<string, unknown> & {
  doors: Record<string, Record<string, unknown>>;
} {
  return JSON.parse(SPEC_TEXT) as ReturnType<typeof base>;
}

/** Parse a value written as JSON; returns the named key on failure. */
function errorKey(value: unknown): string | null {
  const r = parseRules(JSON.stringify(value));
  return r.ok ? null : r.key;
}

function parsed(text: string): MergeGateRules {
  const r = parseRules(text);
  if (!r.ok) throw new Error(`expected a valid file, got ${r.error}`);
  return r.rules;
}

describe("parseRules accepts the default file", () => {
  it("MU-1: the specification §5.1 text parses to the documented values", () => {
    const rules = parsed(SPEC_TEXT);
    expect(rules.version).toBe(1);
    expect(rules.doors.documentation.mode).toBe("off");
    expect(rules.doors.standard.mode).toBe("off");
    expect(rules.doors.documentation.include).toEqual([
      "docs/**",
      "workstream/**",
      "CHANGELOG.md",
      "**/CHANGELOG.md",
    ]);
    expect(rules.always_outside).toHaveLength(8);
    expect(rules.fleet_silence_minutes).toBe(30);
    expect(rules.merge_hold_issue).toBeNull();
    expect(rules.fleet_app).toBeNull();
    expect(rules.reviewer_app).toBeNull();
  });

  it("DEFAULT_RULES equals the §5.1 object, and its serialisation parses back (MC-8)", () => {
    expect(DEFAULT_RULES).toEqual(JSON.parse(SPEC_TEXT));
    expect(serializeRules(DEFAULT_RULES)).toBe(
      JSON.stringify(JSON.parse(SPEC_TEXT), null, 2) + "\n",
    );
    expect(parsed(serializeRules(DEFAULT_RULES))).toEqual(DEFAULT_RULES);
  });

  it("the rules file path is .dev-tasks/merge-gate.json (D-38)", () => {
    expect(RULES_FILE_PATH).toBe(".dev-tasks/merge-gate.json");
  });

  it("every mode is accepted in every door", () => {
    for (const mode of ["off", "shadow", "on"]) {
      const v = base();
      v.doors.documentation.mode = mode;
      v.doors.standard.mode = mode;
      expect(errorKey(v)).toBeNull();
    }
  });
});

describe("parseRules rejects, naming the first error (D-46)", () => {
  it("MU-2: unknown keys are named by path", () => {
    const top = { ...base(), doors2: {} };
    expect(errorKey(top)).toBe("doors2");
    const door = base();
    door.doors.release = { mode: "off" };
    expect(errorKey(door)).toBe("doors.release");
    const exclude = base();
    exclude.doors.documentation.exclude = [];
    expect(errorKey(exclude)).toBe("doors.documentation.exclude");
    const stdInclude = base();
    stdInclude.doors.standard.include = ["docs/**"];
    expect(errorKey(stdInclude)).toBe("doors.standard.include");
  });

  it.each<[string, (v: ReturnType<typeof base>) => void, string]>([
    ['version: "1"', (v) => (v.version = "1"), "version"],
    ["doors: []", (v) => ((v as Record<string, unknown>).doors = []), "doors"],
    ["mode: 1", (v) => (v.doors.documentation.mode = 1), "doors.documentation.mode"],
    [
      'include: "docs/**"',
      (v) => (v.doors.documentation.include = "docs/**"),
      "doors.documentation.include",
    ],
    [
      "include: [1]",
      (v) => (v.doors.documentation.include = [1]),
      "doors.documentation.include[0]",
    ],
    ["always_outside: {}", (v) => (v.always_outside = {}), "always_outside"],
    [
      'fleet_silence_minutes: "30"',
      (v) => (v.fleet_silence_minutes = "30"),
      "fleet_silence_minutes",
    ],
    ['merge_hold_issue: "12"', (v) => (v.merge_hold_issue = "12"), "merge_hold_issue"],
    ["fleet_app: 7", (v) => (v.fleet_app = 7), "fleet_app"],
    ["reviewer_app: true", (v) => (v.reviewer_app = true), "reviewer_app"],
    [
      "standard: null",
      (v) => ((v.doors as Record<string, unknown>).standard = null),
      "doors.standard",
    ],
  ])("MU-3: wrong type %s", (_name, mutate, key) => {
    const v = base();
    mutate(v);
    expect(errorKey(v)).toBe(key);
  });

  it.each(["ON", "Shadow", "enabled", ""])("MU-4: unknown mode %j", (mode) => {
    const v = base();
    v.doors.standard.mode = mode;
    expect(errorKey(v)).toBe("doors.standard.mode");
  });

  it("MU-5: version 0, 2, 1.5 and absent are rejected; 1.0 is the number 1", () => {
    for (const version of [0, 2, 1.5, -1]) {
      expect(errorKey({ ...base(), version })).toBe("version");
    }
    const absent = base();
    delete absent.version;
    expect(errorKey(absent)).toBe("version");
    // JSON makes `1.0` and `1` the same number, so the edge case parses (S-001 edge matrix).
    expect(parseRules(SPEC_TEXT.replace('"version": 1', '"version": 1.0')).ok).toBe(true);
  });

  it("MU-6: fleet_silence_minutes is an integer from 5 to 1440", () => {
    for (const n of [5, 30, 1440])
      expect(errorKey({ ...base(), fleet_silence_minutes: n })).toBeNull();
    for (const n of [4, 0, -1, 5.5, 1441, 10000]) {
      expect(errorKey({ ...base(), fleet_silence_minutes: n })).toBe("fleet_silence_minutes");
    }
  });

  it("MU-7: with two errors, the first in key order is named, the same on every run", () => {
    const v = { ...base(), fleet_silence_minutes: 0, version: 2, zzz: 1, merge_hold_issue: -1 };
    const first = parseRules(JSON.stringify(v));
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.key).toBe("version");
    // Key order is the declared one, not the order of the file.
    const reordered = JSON.stringify({
      merge_hold_issue: -1,
      zzz: 1,
      ...base(),
      fleet_silence_minutes: 0,
      version: 2,
    });
    const again = parseRules(reordered);
    if (!again.ok) expect(again.key).toBe("version");
    // Unknown keys come after every known key.
    expect(errorKey({ zzz: 1, ...base(), reviewer_app: "Bad Slug" })).toBe("reviewer_app");
    expect(errorKey({ zzz: 1, ...base() })).toBe("zzz");
    // Inside doors: documentation, then standard, then unknown doors.
    const doors = base();
    doors.doors.release = { mode: "off" };
    doors.doors.standard.mode = "x";
    doors.doors.documentation.include = ["/x"];
    expect(errorKey(doors)).toBe("doors.documentation.include[0]");
  });

  it.each([
    ["empty file", ""],
    ["whitespace only", "  \n\t"],
    ["an array", "[]"],
    ["null", "null"],
    ["a string", '"x"'],
    ["a number", "1"],
    ["BOM-prefixed JSON", "\uFEFF" + SPEC_TEXT],
    ["a trailing comma", SPEC_TEXT.replace('"reviewer_app": null', '"reviewer_app": null,')],
    ["an empty object", "{}"],
  ])("MU-8: %s is invalid with a reason and never defaults", (_name, text) => {
    const r = parseRules(text);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.length).toBeGreaterThan(0);
      expect(r).not.toHaveProperty("rules");
    }
  });

  it("MU-8: duplicate keys follow JSON.parse, the last wins", () => {
    const dup = SPEC_TEXT.replace(
      '"standard": { "mode": "off" }',
      '"standard": { "mode": "off", "mode": "on" }',
    );
    expect(parsed(dup).doors.standard.mode).toBe("on");
    const dupBad = SPEC_TEXT.replace(
      '"standard": { "mode": "off" }',
      '"standard": { "mode": "on", "mode": "ON" }',
    );
    expect(parseRules(dupBad).ok).toBe(false);
  });

  it("MU-9: `include: []` is accepted", () => {
    const v = base();
    v.doors.documentation.include = [];
    expect(errorKey(v)).toBeNull();
    expect(errorKey({ ...base(), always_outside: [] })).toBeNull();
  });

  it("MU-11: merge_hold_issue is null or a positive integer", () => {
    for (const n of [null, 1, 7, 123456])
      expect(errorKey({ ...base(), merge_hold_issue: n })).toBeNull();
    for (const n of [0, -3, 7.5, "7", true, []]) {
      expect(errorKey({ ...base(), merge_hold_issue: n })).toBe("merge_hold_issue");
    }
  });

  it("MU-12: every key is required, at every level", () => {
    for (const key of [
      "version",
      "doors",
      "always_outside",
      "fleet_silence_minutes",
      "merge_hold_issue",
      "fleet_app",
      "reviewer_app",
    ]) {
      const v = base();
      delete v[key];
      const r = parseRules(JSON.stringify(v));
      expect(r.ok, key).toBe(false);
      if (!r.ok) {
        expect(r.key).toBe(key);
        expect(r.error).toMatch(/missing/);
      }
    }
    const noStandard = base();
    delete noStandard.doors.standard;
    expect(errorKey(noStandard)).toBe("doors.standard");
    const noMode = base();
    delete noMode.doors.documentation.mode;
    expect(errorKey(noMode)).toBe("doors.documentation.mode");
    const noInclude = base();
    delete noInclude.doors.documentation.include;
    expect(errorKey(noInclude)).toBe("doors.documentation.include");
  });

  it.each([
    ["", "empty"],
    ["/docs/**", "leading /"],
    ["docs/", "trailing /"],
    ["docs\\a.md", "backslash"],
    ["docs/./a.md", ". segment"],
    ["../docs/**", ".. segment"],
    ["docs//x", "empty segment (D-63)"],
    ["**//CHANGELOG.md", "empty segment (D-63)"],
  ])("MU-19: an invalid pattern %j (%s) is rejected in include and always_outside", (pattern) => {
    const inc = base();
    inc.doors.documentation.include = ["docs/**", pattern];
    expect(errorKey(inc)).toBe("doors.documentation.include[1]");
    expect(errorKey({ ...base(), always_outside: [pattern] })).toBe("always_outside[0]");
  });

  it("the error string names the key and the reason", () => {
    const r = parseRules(JSON.stringify({ ...base(), fleet_silence_minutes: 2 }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("fleet_silence_minutes");
      expect(r.error).toMatch(/5 to 1440/);
    }
  });
});

describe("trusted App slugs (D-51, S-001 AC-6)", () => {
  it.each(["dev-tasks-fleet", "code-review-agent", "app1", "a"])("accepts %j", (slug) => {
    expect(errorKey({ ...base(), fleet_app: slug, reviewer_app: slug })).toBeNull();
    expect(parsed(JSON.stringify({ ...base(), fleet_app: slug })).fleet_app).toBe(slug);
  });

  it.each(["", "Fleet", "dev-tasks-fleet[bot]", "has space", "-lead", "under_score", "a/b"])(
    "rejects %j",
    (slug) => {
      expect(errorKey({ ...base(), fleet_app: slug })).toBe("fleet_app");
      expect(errorKey({ ...base(), reviewer_app: slug })).toBe("reviewer_app");
    },
  );
});

describe("the built-in floor (D-45, S-001 AC-5)", () => {
  const DEFAULT = parsed(SPEC_TEXT);

  it("MU-10: the floor is exactly six frozen patterns", () => {
    expect(FLOOR).toHaveLength(6);
    expect(Object.isFrozen(FLOOR)).toBe(true);
    const copy = { ...DEFAULT, always_outside: [] };
    expect(outsidePattern(copy, ".claude/settings.json")).not.toBeNull();
  });

  it.each([
    "docs/CLAUDE.md",
    "workstream/agents.md",
    "workstream/AGENTS.md",
    "docs/.claude/x.md",
    "docs/.claude/x.json",
    ".Github/x.yml",
    "CLAUDE.md",
    "Claude.md",
    "AGENTS.md",
    ".Claude/x",
    ".claude/settings.json",
    ".github/workflows/ci.yml",
    ".kiro/steering/x.md",
    ".dev-tasks/merge-gate.json",
    ".DEV-TASKS/merge-gate.json",
    "a/b/.kiro/c",
    "docs/CLAUDE.md/inner.md",
  ])("MU-21, MU-22: %j is outside every door, even when include lists it", (path) => {
    const hostile: MergeGateRules = {
      ...DEFAULT,
      doors: {
        documentation: {
          mode: "on",
          include: ["**", ".claude/**", "CLAUDE.md", ".github/**", ".dev-tasks/**"],
        },
        standard: { mode: "on" },
      },
      always_outside: [],
    };
    expect(outsidePattern(hostile, path)).not.toBeNull();
    expect(outsidePattern(DEFAULT, path)).not.toBeNull();
  });

  it("names the floor pattern, or the always_outside entry, that keeps a file out", () => {
    expect(outsidePattern(DEFAULT, "docs/CLAUDE.md")).toBe("**/CLAUDE.md/**");
    expect(outsidePattern(DEFAULT, "docs/runbooks/a.md")).toBe("docs/runbooks/**");
    expect(outsidePattern(DEFAULT, "docs/Runbooks/runbook-a.md")).toBe("docs/runbooks/**");
    expect(outsidePattern(DEFAULT, "migrations/001.sql")).toBe("**/migrations/**");
    expect(outsidePattern(DEFAULT, "design.md")).toBe("DESIGN.md");
  });

  it("files merely resembling the floor are not outside", () => {
    for (const path of [
      "docs/guide.md",
      "docs/claude-notes.md",
      "docs/agents.md.bak",
      "docs/github/x.md",
      "docs/.claudex/x.md",
      "CHANGELOG.md",
    ]) {
      expect(outsidePattern(DEFAULT, path), path).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// RT-7: mutation fuzz of the §5.1 file.
// ---------------------------------------------------------------------------

describe("RT-7: mutated rules files", () => {
  const seed = seedFromEnv(372_007);
  const label = `seed ${seed} (MIGRATE_SEED=${seed} to replay)`;
  const VALUES: unknown[] = [
    null,
    0,
    1,
    -1,
    5,
    1440,
    1441,
    2.5,
    "",
    "off",
    "shadow",
    "on",
    "ON",
    "docs/**",
    "/x",
    [],
    ["docs/**"],
    ["../x"],
    [1],
    {},
    { mode: "off" },
    true,
    "app-slug",
  ];
  const PATHS: string[][] = [
    ["version"],
    ["doors"],
    ["doors", "documentation"],
    ["doors", "documentation", "mode"],
    ["doors", "documentation", "include"],
    ["doors", "standard"],
    ["doors", "standard", "mode"],
    ["always_outside"],
    ["fleet_silence_minutes"],
    ["merge_hold_issue"],
    ["fleet_app"],
    ["reviewer_app"],
    ["extra"],
    ["doors", "extra"],
  ];

  /** The test's own reading of §5.1: is this object valid? Written independently. */
  function referenceValid(v: Record<string, unknown>): boolean {
    const isObj = (x: unknown): x is Record<string, unknown> =>
      typeof x === "object" && x !== null && !Array.isArray(x);
    const keysExactly = (o: Record<string, unknown>, keys: string[]) =>
      Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
    const mode = (m: unknown) => m === "off" || m === "shadow" || m === "on";
    const pattern = (p: unknown) =>
      typeof p === "string" &&
      p !== "" &&
      !p.startsWith("/") &&
      !p.endsWith("/") &&
      !p.includes("\\") &&
      p.split("/").every((s) => s !== "." && s !== "..");
    const patterns = (a: unknown) => Array.isArray(a) && a.every(pattern);
    const slug = (s: unknown) =>
      s === null || (typeof s === "string" && /^[a-z0-9][a-z0-9-]*$/.test(s));
    if (
      !keysExactly(v, [
        "version",
        "doors",
        "always_outside",
        "fleet_silence_minutes",
        "merge_hold_issue",
        "fleet_app",
        "reviewer_app",
      ])
    )
      return false;
    if (v.version !== 1) return false;
    const doors = v.doors;
    if (!isObj(doors) || !keysExactly(doors, ["documentation", "standard"])) return false;
    const d = doors.documentation;
    const s = doors.standard;
    if (!isObj(d) || !keysExactly(d, ["mode", "include"]) || !mode(d.mode) || !patterns(d.include))
      return false;
    if (!isObj(s) || !keysExactly(s, ["mode"]) || !mode(s.mode)) return false;
    if (!patterns(v.always_outside)) return false;
    const f = v.fleet_silence_minutes;
    if (typeof f !== "number" || !Number.isInteger(f) || f < 5 || f > 1440) return false;
    const h = v.merge_hold_issue;
    if (h !== null && (typeof h !== "number" || !Number.isInteger(h) || h < 1)) return false;
    return slug(v.fleet_app) && slug(v.reviewer_app);
  }

  it("2,000 mutations: valid exactly when the reference says so, never a throw, never a default", () => {
    const r = prng(seed);
    const KEY_PATH = /^[a-z_]+(\.[a-z_]+)*(\[\d+\])?$|^file$/;
    const seen = { valid: 0, invalid: 0 };
    for (let n = 0; n < 2000; n++) {
      const v = base() as Record<string, unknown>;
      for (let m = r.int(1, 3); m > 0; m--) {
        const path = r.pick(PATHS);
        let target: unknown = v;
        for (const seg of path.slice(0, -1)) {
          target =
            typeof target === "object" && target !== null
              ? (target as Record<string, unknown>)[seg]
              : undefined;
        }
        if (typeof target !== "object" || target === null || Array.isArray(target)) continue;
        const obj = target as Record<string, unknown>;
        const last = path[path.length - 1];
        if (r.bool(0.25)) delete obj[last];
        else obj[last] = structuredClone(r.pick(VALUES));
      }
      const order = r.shuffle(Object.keys(v));
      const text = JSON.stringify(Object.fromEntries(order.map((k) => [k, v[k]])));
      let result: ReturnType<typeof parseRules>;
      expect(() => (result = parseRules(text)), `${label}: ${text}`).not.toThrow();
      result = parseRules(text);
      expect(result.ok, `${label}: ${text}`).toBe(referenceValid(v));
      if (result.ok) expect(result.rules).toEqual(v);
      else expect(result.key, `${label}: ${text}`).toMatch(KEY_PATH);
      seen[result.ok ? "valid" : "invalid"]++;
    }
    // Both branches are exercised, so the comparison is not vacuous.
    expect(seen.valid, label).toBeGreaterThan(50);
    expect(seen.invalid, label).toBeGreaterThan(50);
  });
});
