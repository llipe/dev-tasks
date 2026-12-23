/**
 * S-001 at Layer 1, in process (qa-engineer completion gate, #372).
 *
 * `init-cli.test.ts` drives `dev-tasks merge-gate init` through a spawned
 * binary, which in-process V8 coverage does not record, so `core/merge-gate/
 * init.ts` measured 0%. These tests call `initMergeGate`, `formatMergeGateInit`
 * and `parseMergeGateArgs` directly, and add the branches the spawned tests
 * cannot reach cheaply: a directory or a dangling symlink at the rules path
 * (never replaced, named as unreadable), and `.dev-tasks` being a file.
 *
 * They also pin security-negative floor cases (D-45) for path spellings a
 * caller might pass unnormalised, and prototype keys in the rules file (D-46).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MERGE_GATE_SETUP_STEPS,
  formatMergeGateInit,
  initMergeGate,
} from "#core/merge-gate/init.js";
import {
  DEFAULT_RULES,
  RULES_FILE_PATH,
  outsidePattern,
  parseRules,
  serializeRules,
} from "#core/merge-gate/rules.js";
import { parseArgs, parseMergeGateArgs, validateGlobalArgs } from "../../../bin/parse-args.js";

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "merge-gate-init-unit-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("initMergeGate (S-001 AC-1, AC-2; business rule: never overwrites)", () => {
  it("writes the default rules file when absent, creating .dev-tasks/", () => {
    const result = initMergeGate(tmp);
    expect(result).toEqual({ created: true, path: RULES_FILE_PATH });
    const text = readFileSync(join(tmp, RULES_FILE_PATH), "utf-8");
    expect(text).toBe(serializeRules(DEFAULT_RULES));
    expect(text.endsWith("}\n")).toBe(true);
    expect(text).toContain('\n  "version": 1,\n');
    const parsed = parseRules(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.rules.doors.documentation.mode).toBe("off");
      expect(parsed.rules.doors.standard.mode).toBe("off");
    }
  });

  it("writes into an existing .dev-tasks/ without touching its other files", () => {
    mkdirSync(join(tmp, ".dev-tasks"));
    writeFileSync(join(tmp, ".dev-tasks/manifest.json"), "{}\n");
    expect(initMergeGate(tmp).created).toBe(true);
    expect(readFileSync(join(tmp, ".dev-tasks/manifest.json"), "utf-8")).toBe("{}\n");
  });

  it("a second call changes nothing and reports a valid existing file", () => {
    initMergeGate(tmp);
    const before = readFileSync(join(tmp, RULES_FILE_PATH), "utf-8");
    expect(initMergeGate(tmp)).toEqual({ created: false, path: RULES_FILE_PATH, problem: null });
    expect(readFileSync(join(tmp, RULES_FILE_PATH), "utf-8")).toBe(before);
  });

  it("an existing invalid file is kept byte for byte and its first error is named", () => {
    mkdirSync(join(tmp, ".dev-tasks"));
    const invalid = '{"version": 2}';
    writeFileSync(join(tmp, RULES_FILE_PATH), invalid);
    const result = initMergeGate(tmp);
    expect(result).toEqual({
      created: false,
      path: RULES_FILE_PATH,
      problem: "version: must be 1, not 2",
    });
    expect(readFileSync(join(tmp, RULES_FILE_PATH), "utf-8")).toBe(invalid);
  });

  it("an empty existing file is never replaced by defaults", () => {
    mkdirSync(join(tmp, ".dev-tasks"));
    writeFileSync(join(tmp, RULES_FILE_PATH), "");
    const result = initMergeGate(tmp);
    expect(result.created).toBe(false);
    expect(!result.created && result.problem).toMatch(/^file: is not valid JSON/);
    expect(readFileSync(join(tmp, RULES_FILE_PATH), "utf-8")).toBe("");
  });

  it("a directory at the rules path is not replaced and is named as unreadable", () => {
    mkdirSync(join(tmp, RULES_FILE_PATH), { recursive: true });
    const result = initMergeGate(tmp);
    expect(result.created).toBe(false);
    expect(!result.created && result.problem).toMatch(/^cannot be read \(/);
    expect(lstatSync(join(tmp, RULES_FILE_PATH)).isDirectory()).toBe(true);
  });

  it("a dangling symlink at the rules path is not followed or replaced (the `wx` EEXIST branch)", () => {
    mkdirSync(join(tmp, ".dev-tasks"));
    const target = join(tmp, "elsewhere.json");
    symlinkSync(target, join(tmp, RULES_FILE_PATH));
    const result = initMergeGate(tmp);
    expect(result.created).toBe(false);
    expect(!result.created && result.problem).toMatch(/^cannot be read \(/);
    expect(existsSync(target)).toBe(false);
    expect(lstatSync(join(tmp, RULES_FILE_PATH)).isSymbolicLink()).toBe(true);
  });

  it("`.dev-tasks` being a file is an error, and the file is left as it was", () => {
    writeFileSync(join(tmp, ".dev-tasks"), "not a directory");
    expect(() => initMergeGate(tmp)).toThrow();
    expect(readFileSync(join(tmp, ".dev-tasks"), "utf-8")).toBe("not a directory");
    expect(readdirSync(tmp)).toEqual([".dev-tasks"]);
  });
});

describe("formatMergeGateInit (S-001 AC-1, AC-2)", () => {
  it("names the file and the five remaining setup steps, numbered in order", () => {
    const text = formatMergeGateInit({ created: true, path: RULES_FILE_PATH });
    expect(text.split("\n")[0]).toBe(`Wrote ${RULES_FILE_PATH} with every door off.`);
    expect(MERGE_GATE_SETUP_STEPS).toHaveLength(5);
    expect(Object.isFrozen(MERGE_GATE_SETUP_STEPS)).toBe(true);
    MERGE_GATE_SETUP_STEPS.forEach((step, i) => {
      expect(text).toContain(`  ${i + 1}. ${step}`);
    });
    expect(MERGE_GATE_SETUP_STEPS[0]).toMatch(/hold issue and pin it/);
    expect(MERGE_GATE_SETUP_STEPS[1]).toMatch(/`merge-hold`/);
    expect(MERGE_GATE_SETUP_STEPS[2]).toMatch(/merge_hold_issue/);
    expect(MERGE_GATE_SETUP_STEPS[2]).toMatch(/fleet_app/);
    expect(MERGE_GATE_SETUP_STEPS[2]).toMatch(/reviewer_app/);
    expect(MERGE_GATE_SETUP_STEPS[3]).toMatch(/fleet rules/);
    expect(MERGE_GATE_SETUP_STEPS[4]).toMatch(/pull request/);
  });

  it("says the file exists and that nothing changed, valid or not", () => {
    const line = `${RULES_FILE_PATH} already exists; nothing changed.`;
    expect(formatMergeGateInit({ created: false, path: RULES_FILE_PATH, problem: null })).toBe(
      line,
    );
    expect(
      formatMergeGateInit({ created: false, path: RULES_FILE_PATH, problem: "version: x" }),
    ).toBe(line);
  });
});

describe("parseMergeGateArgs (S-001 AC-8, LT-1)", () => {
  const parse = (argv: string[]) => parseMergeGateArgs(parseArgs(argv));

  it("accepts exactly `merge-gate init`", () => {
    expect(parse(["merge-gate", "init"])).toEqual({ ok: true, verb: "init" });
  });

  it.each([
    [["merge-gate"], /give a verb/],
    [["merge-gate", "frobnicate"], /unknown verb frobnicate/],
    [["merge-gate", "INIT"], /unknown verb INIT/],
    [["merge-gate", "init", "extra"], /unexpected argument extra/],
    [["merge-gate", "init", "--bogus"], /unknown flag --bogus/],
    [["merge-gate", "--bogus", "init"], /unknown flag --bogus/],
    [["merge-gate", "init", "--force"], /--force does not apply/],
    [["merge-gate", "init", "--json"], /--json does not apply/],
    [["merge-gate", "init", "--target", "x"], /--target/],
    [["merge-gate", "init", "--repo", "a/b"], /--repo does not apply/],
  ])("%j is invalid usage", (argv, error) => {
    const r = parse(argv);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(error);
  });

  it("the global check leaves merge-gate to its own parser", () => {
    expect(validateGlobalArgs(parseArgs(["merge-gate", "init", "--repo", "a/b"]))).toBeNull();
  });
});

describe("security-negative: the floor holds for unnormalised path spellings (D-45)", () => {
  it.each([
    "./.claude/settings.json",
    "/CLAUDE.md",
    "docs//CLAUDE.md",
    "docs/./AGENTS.md",
    "docs/../.github/workflows/x.yml",
    ".github/",
    ".claude",
    ".github",
    "a/.DEV-TASKS",
    "docs/AgEnTs.Md",
    "docs/CLAUDE.MD",
    "x/y/z/w/v/u/t/s/r/q/p/o/n/m/l/k/j/i/h/g/f/e/d/c/b/a/.kiro/k.md",
  ])('%j is outside even with include ["**"] and always_outside []', (path) => {
    const rules = {
      ...DEFAULT_RULES,
      doors: {
        documentation: { mode: "on" as const, include: ["**"] },
        standard: { mode: "on" as const },
      },
      always_outside: [],
    };
    expect(outsidePattern(rules, path)).not.toBeNull();
  });
});

describe("security-negative: prototype keys are unknown keys, never merged in (D-46)", () => {
  const text = serializeRules(DEFAULT_RULES);

  it.each([
    ['"version": 1,', '"__proto__": {"fleet_app": "evil"}, "version": 1,', "__proto__"],
    ['"version": 1,', '"constructor": {}, "version": 1,', "constructor"],
    ['"mode": "off",', '"mode": "off", "__proto__": null,', "doors.documentation.__proto__"],
  ])("prototype key %#", (from, to, key) => {
    const r = parseRules(text.replace(from, to));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.key).toBe(key);
  });

  it("a parsed default object carries no inherited trusted App", () => {
    const r = parseRules(text);
    expect(r.ok && r.rules.fleet_app).toBeNull();
    expect(r.ok && r.rules.reviewer_app).toBeNull();
  });
});
