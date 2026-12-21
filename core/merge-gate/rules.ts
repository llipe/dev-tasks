/**
 * The merge gate's rules file, `.dev-tasks/merge-gate.json` (specification
 * §5.1; D-38, D-45, D-46, D-51): its type, the default `init` writes, the
 * parser and validator, and the built-in floor.
 *
 * The file is consumer-owned (`bundle-manifest.json` `consumer_owned_paths`)
 * and is read from the default branch only. An invalid file is never replaced
 * by defaults: `parseRules` names the first error and returns no rules.
 */
import { invalidPatternReason, matchPattern } from "./patterns.js";

export const RULES_FILE_PATH = ".dev-tasks/merge-gate.json";

export type DoorMode = "off" | "shadow" | "on";
export const DOOR_MODES: readonly DoorMode[] = Object.freeze(["off", "shadow", "on"]);

export interface MergeGateRules {
  version: 1;
  doors: {
    documentation: { mode: DoorMode; include: string[] };
    standard: { mode: DoorMode };
  };
  always_outside: string[];
  fleet_silence_minutes: number;
  merge_hold_issue: number | null;
  /** The GitHub App slug whose `[bot]` account may post fleet answers; `null` trusts none (D-51). */
  fleet_app: string | null;
  /** The GitHub App slug whose `[bot]` account may post review verdicts; `null` trusts none (D-51). */
  reviewer_app: string | null;
}

/**
 * The built-in floor (D-45): a segment named `CLAUDE.md` or `AGENTS.md`, or
 * a segment `.claude`, `.github`, `.kiro` or `.dev-tasks`, at any depth and
 * in any case. Code, not data: no edit to the rules file can remove it, and
 * the rules file itself sits under `.dev-tasks/`.
 */
export const FLOOR: readonly string[] = Object.freeze([
  "**/CLAUDE.md/**",
  "**/AGENTS.md/**",
  "**/.claude/**",
  "**/.github/**",
  "**/.kiro/**",
  "**/.dev-tasks/**",
]);

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** What `init` writes: every door `off`, the default lists, nothing trusted (specification §5.1). */
export const DEFAULT_RULES: Readonly<MergeGateRules> = deepFreeze<MergeGateRules>({
  version: 1,
  doors: {
    documentation: {
      mode: "off",
      include: ["docs/**", "workstream/**", "CHANGELOG.md", "**/CHANGELOG.md"],
    },
    standard: { mode: "off" },
  },
  always_outside: [
    "docs/runbooks/**",
    "docs/adr/**",
    "docs/tech.md",
    "docs/product.md",
    "DESIGN.md",
    "TESTING.md",
    "infra/**",
    "**/migrations/**",
  ],
  fleet_silence_minutes: 30,
  merge_hold_issue: null,
  fleet_app: null,
  reviewer_app: null,
});

/** Two-space indentation and a final newline (D-46). */
export function serializeRules(rules: Readonly<MergeGateRules>): string {
  return JSON.stringify(rules, null, 2) + "\n";
}

export type ParseRulesResult =
  | { ok: true; rules: MergeGateRules }
  | {
      ok: false;
      /** The key path of the first error, e.g. `doors.documentation.include[1]`; `file` for the whole file. */
      key: string;
      /** `<key>: <reason>`, for a comment or the terminal. */
      error: string;
    };

interface Problem {
  key: string;
  reason: string;
}

type Check = (value: unknown, key: string) => Problem | null;

function show(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * An object whose keys are exactly `fields`, checked in the declared order,
 * then any unknown key (D-46): the first problem found is the one named.
 */
function object(fields: [string, Check][]): Check {
  return (value, key) => {
    if (!isObject(value)) return { key, reason: `must be an object, not ${show(value)}` };
    const at = (name: string) => (key === "file" ? name : `${key}.${name}`);
    for (const [name, check] of fields) {
      if (!Object.hasOwn(value, name)) return { key: at(name), reason: "is missing" };
      const problem = check(value[name], at(name));
      if (problem !== null) return problem;
    }
    for (const name of Object.keys(value)) {
      if (!fields.some(([known]) => known === name)) {
        return { key: at(name), reason: "is not a known key" };
      }
    }
    return null;
  };
}

function integer(value: unknown, key: string): Problem | null {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    return { key, reason: `must be an integer, not ${show(value)}` };
  }
  return null;
}

const version: Check = (value, key) =>
  integer(value, key) ?? (value === 1 ? null : { key, reason: `must be 1, not ${show(value)}` });

const mode: Check = (value, key) =>
  typeof value === "string" && (DOOR_MODES as readonly string[]).includes(value)
    ? null
    : { key, reason: `must be "off", "shadow" or "on", not ${show(value)}` };

const patterns: Check = (value, key) => {
  if (!Array.isArray(value))
    return { key, reason: `must be an array of patterns, not ${show(value)}` };
  for (const [i, item] of value.entries()) {
    const at = `${key}[${i}]`;
    if (typeof item !== "string")
      return { key: at, reason: `must be a pattern string, not ${show(item)}` };
    const invalid = invalidPatternReason(item);
    if (invalid !== null) return { key: at, reason: `pattern ${show(item)} ${invalid}` };
  }
  return null;
};

const silenceMinutes: Check = (value, key) =>
  integer(value, key) ??
  ((value as number) >= 5 && (value as number) <= 1440
    ? null
    : { key, reason: `must be from 5 to 1440 minutes, not ${show(value)}` });

const holdIssue: Check = (value, key) =>
  value === null || (typeof value === "number" && Number.isInteger(value) && value > 0)
    ? null
    : { key, reason: `must be null or a positive issue number, not ${show(value)}` };

/** A GitHub App slug: lowercase letters, digits and hyphens, not starting with a hyphen. */
export const APP_SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;

const appSlug: Check = (value, key) =>
  value === null || (typeof value === "string" && APP_SLUG.test(value))
    ? null
    : { key, reason: `must be null or a GitHub App slug (without [bot]), not ${show(value)}` };

const rulesFile: Check = object([
  ["version", version],
  [
    "doors",
    object([
      [
        "documentation",
        object([
          ["mode", mode],
          ["include", patterns],
        ]),
      ],
      ["standard", object([["mode", mode]])],
    ]),
  ],
  ["always_outside", patterns],
  ["fleet_silence_minutes", silenceMinutes],
  ["merge_hold_issue", holdIssue],
  ["fleet_app", appSlug],
  ["reviewer_app", appSlug],
]);

/**
 * Parse the text of a rules file. Duplicate keys follow `JSON.parse` (the
 * last wins, D-46); a byte-order mark, a trailing comma or anything else
 * `JSON.parse` refuses is invalid.
 */
export function parseRules(text: string): ParseRulesResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { ok: false, key: "file", error: `file: is not valid JSON (${reason})` };
  }
  const problem = isObject(value)
    ? rulesFile(value, "file")
    : { key: "file", reason: `must be a JSON object, not ${show(value)}` };
  if (problem !== null) {
    return { ok: false, key: problem.key, error: `${problem.key}: ${problem.reason}` };
  }
  return { ok: true, rules: value as unknown as MergeGateRules };
}

/**
 * The pattern that keeps `path` outside every door, or `null` when none does:
 * the floor first, then `always_outside`, both ignoring case (D-45). The
 * floor applies whatever `include` says.
 */
export function outsidePattern(rules: Readonly<MergeGateRules>, path: string): string | null {
  for (const pattern of [...FLOOR, ...rules.always_outside]) {
    if (matchPattern(pattern, path, { ignoreCase: true })) return pattern;
  }
  return null;
}
