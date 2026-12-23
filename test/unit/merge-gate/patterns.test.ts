/**
 * S-001 AC-4 (D-45, D-46): the rules-file pattern matcher. `*` matches
 * within one segment, `**` matches zero or more whole segments, everything
 * else is literal. Exclusion matching ignores case, inclusion respects it.
 * MU-13 to MU-20 and RT-2 of `workstream/test-plan-merge-gate-release-1.md`.
 */
import { describe, it, expect } from "vitest";
import { invalidPatternReason, matchPattern } from "#core/merge-gate/patterns.js";
import { prng, seedFromEnv } from "../migrate-projects/helpers/prng.js";

const included = (pattern: string, path: string) =>
  matchPattern(pattern, path, { ignoreCase: false });
const excluded = (pattern: string, path: string) =>
  matchPattern(pattern, path, { ignoreCase: true });

describe("matchPattern", () => {
  it("MU-13: `docs/**` matches everything under docs/ and nothing else", () => {
    for (const p of ["docs/a.md", "docs/a/b/c.md"]) expect(included("docs/**", p)).toBe(true);
    for (const p of ["doc/a.md", "xdocs/a.md", "docs.md", "a/docs/b.md"]) {
      expect(included("docs/**", p)).toBe(false);
    }
  });

  it("MU-14: `**/CHANGELOG.md` matches at any depth, the root included (D-46)", () => {
    for (const p of ["CHANGELOG.md", "a/CHANGELOG.md", "a/b/CHANGELOG.md"]) {
      expect(included("**/CHANGELOG.md", p)).toBe(true);
    }
    for (const p of ["CHANGELOG.md.bak", "a/changelog.md", "a/xCHANGELOG.md"]) {
      expect(included("**/CHANGELOG.md", p)).toBe(false);
    }
  });

  it("MU-15: `*` stays inside one segment and may match the empty string", () => {
    expect(included("docs/*.md", "docs/a.md")).toBe(true);
    expect(included("docs/*.md", "docs/.md")).toBe(true);
    expect(included("docs/*.md", "docs/a/b.md")).toBe(false);
    expect(included("*", "a")).toBe(true);
    expect(included("*", "a/b")).toBe(false);
    expect(included("a*b*c", "abc")).toBe(true);
    expect(included("a*b*c", "axxbyyc")).toBe(true);
    expect(included("a*b*c", "acb")).toBe(false);
    expect(included("ab*ba", "aba")).toBe(false);
  });

  it("MU-16: everything else is literal", () => {
    expect(included("docs/a.b", "docs/aXb")).toBe(false);
    expect(included("docs/a.b", "docs/a.b")).toBe(true);
    for (const literal of [
      "docs/[ab].md",
      "docs/a?.md",
      "docs/{a,b}.md",
      "docs/a+.md",
      "docs/(a).md",
      "docs/^a$.md",
      "docs/a|b.md",
    ]) {
      expect(included(literal, literal)).toBe(true);
    }
    expect(included("docs/[ab].md", "docs/a.md")).toBe(false);
    expect(included("docs/a?.md", "docs/ab.md")).toBe(false);
    expect(included("docs/{a,b}.md", "docs/a.md")).toBe(false);
    expect(included("docs/a+.md", "docs/aa.md")).toBe(false);
    expect(included("docs/(a).md", "docs/a.md")).toBe(false);
  });

  it("MU-17: inclusion is case-sensitive; exclusion ignores case (D-45)", () => {
    expect(included("docs/**", "Docs/a.md")).toBe(false);
    expect(included("CLAUDE.md", "claude.md")).toBe(false);
    expect(excluded("docs/**", "Docs/a.md")).toBe(true);
    expect(excluded("CLAUDE.md", "claude.md")).toBe(true);
    expect(excluded("docs/runbooks/**", "docs/Runbooks/runbook-a.md")).toBe(true);
  });

  it("MU-18: `**/migrations/**` covers a root migrations/ directory (D-46)", () => {
    for (const p of [
      "migrations/x.sql",
      "migrations/001.sql",
      "db/migrations/001.sql",
      "a/b/migrations/x/y.sql",
      // A file named `migrations` is matched too: every ambiguity falls toward the owner.
      "db/migrations",
    ]) {
      expect(excluded("**/migrations/**", p)).toBe(true);
    }
    expect(excluded("**/migrations/**", "db/migrationsx/1.sql")).toBe(false);
    expect(excluded("**/migrations/**", "db/xmigrations/1.sql")).toBe(false);
  });

  it("`**` in the middle matches zero or more segments", () => {
    expect(included("a/**/b", "a/b")).toBe(true);
    expect(included("a/**/b", "a/x/b")).toBe(true);
    expect(included("a/**/b", "a/x/y/b")).toBe(true);
    expect(included("a/**/b", "a/x/y/c")).toBe(false);
    expect(included("**", "anything/at/all")).toBe(true);
    expect(included("**/**/x", "x")).toBe(true);
  });

  it("`**` that is not a whole segment is a one-segment wildcard", () => {
    expect(included("docs/a**", "docs/abc")).toBe(true);
    expect(included("docs/a**", "docs/a/b")).toBe(false);
  });

  it("MU-20: spaces, non-ASCII and 255-byte segments follow the same rules", () => {
    expect(included("docs/**", "docs/my file.md")).toBe(true);
    expect(included("docs/* file.md", "docs/my file.md")).toBe(true);
    expect(included("docs/café.md", "docs/café.md")).toBe(true);
    expect(included("docs/*.md", "docs/café.md")).toBe(true);
    expect(included("docs/café.md", "docs/cafe.md")).toBe(false);
    expect(excluded("docs/CAFÉ.md", "docs/café.md")).toBe(true);
    const long = "x".repeat(252) + ".md";
    expect(included("docs/*.md", `docs/${long}`)).toBe(true);
    expect(included(`docs/${long}`, `docs/${long}`)).toBe(true);
  });
});

describe("invalidPatternReason (MU-19, D-46)", () => {
  it.each([
    ["", "empty"],
    ["/docs/**", "starts with /"],
    ["docs/", "ends with /"],
    ["/", "starts with /"],
    ["docs\\a.md", "backslash"],
    ["./docs/**", ". segment"],
    ["docs/./a.md", ". segment"],
    ["docs/../a.md", ".. segment"],
    ["..", ".. segment"],
    ["docs//x", "empty segment (D-63)"],
    ["docs///x", "empty segment (D-63)"],
    ["a//**", "empty segment (D-63)"],
  ])("%j is invalid (%s)", (pattern) => {
    expect(invalidPatternReason(pattern)).not.toBeNull();
  });

  it("names the empty segment (D-63)", () => {
    expect(invalidPatternReason("docs//x")).toBe("has an empty segment");
  });

  it.each([
    "docs/**",
    "**",
    "*",
    "CHANGELOG.md",
    "**/CHANGELOG.md",
    ".github/**",
    "docs/.hidden.md",
    "docs/...md",
    "a...b/c",
  ])("%j is valid", (pattern) => {
    expect(invalidPatternReason(pattern)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// RT-2: property test against an independent reference matcher written here,
// a dynamic-programming matcher (not a translation of production's code).
// ---------------------------------------------------------------------------

function refSegment(pattern: string, segment: string, ignoreCase: boolean): boolean {
  const p = ignoreCase ? pattern.toLowerCase() : pattern;
  const s = ignoreCase ? segment.toLowerCase() : segment;
  // dp[i][j]: p[0..i) matches s[0..j)
  const dp: boolean[][] = Array.from({ length: p.length + 1 }, () =>
    new Array<boolean>(s.length + 1).fill(false),
  );
  dp[0][0] = true;
  for (let i = 1; i <= p.length; i++) {
    for (let j = 0; j <= s.length; j++) {
      if (p[i - 1] === "*") dp[i][j] = dp[i - 1][j] || (j > 0 && dp[i][j - 1]);
      else dp[i][j] = j > 0 && dp[i - 1][j - 1] && p[i - 1] === s[j - 1];
    }
  }
  return dp[p.length][s.length];
}

function refPath(pattern: string, path: string, ignoreCase: boolean): boolean {
  const p = pattern.split("/");
  const s = path.split("/");
  const dp: boolean[][] = Array.from({ length: p.length + 1 }, () =>
    new Array<boolean>(s.length + 1).fill(false),
  );
  dp[0][0] = true;
  for (let i = 1; i <= p.length; i++) {
    for (let j = 0; j <= s.length; j++) {
      if (p[i - 1] === "**") dp[i][j] = dp[i - 1][j] || (j > 0 && dp[i][j - 1]);
      else dp[i][j] = j > 0 && dp[i - 1][j - 1] && refSegment(p[i - 1], s[j - 1], ignoreCase);
    }
  }
  return dp[p.length][s.length];
}

describe("RT-2: matcher agrees with a reference", () => {
  const seed = seedFromEnv(372_001);
  const label = `seed ${seed} (MIGRATE_SEED=${seed} to replay)`;
  const PATTERN_SEGMENTS = [
    "a",
    "b",
    "A",
    "ab",
    "a.b",
    "[a]",
    "+",
    "(",
    "?",
    "$",
    "*",
    "**",
    "a*",
    "*b",
    "a*b",
    "*.*",
  ];
  const PATH_SEGMENTS = ["a", "b", "A", "B", "ab", "aB", "aXb", "a.b", "[a]", "+", "(", "?", "$"];

  it("5,000 random pattern and path pairs match exactly when the reference says so", () => {
    const r = prng(seed);
    for (let n = 0; n < 5000; n++) {
      const pattern = Array.from({ length: r.int(1, 4) }, () => r.pick(PATTERN_SEGMENTS)).join("/");
      const path = Array.from({ length: r.int(1, 5) }, () => r.pick(PATH_SEGMENTS)).join("/");
      for (const ignoreCase of [false, true]) {
        expect(
          matchPattern(pattern, path, { ignoreCase }),
          `${label}: ${pattern} vs ${path} (ignoreCase ${ignoreCase})`,
        ).toBe(refPath(pattern, path, ignoreCase));
      }
    }
  });

  it("flipping the case of one letter in a literal path never keeps a case-sensitive match", () => {
    const r = prng(seed + 1);
    const LITERALS = ["docs", "Guide.md", "a.b", "runbooks", "CHANGELOG.md", "x"];
    for (let n = 0; n < 1000; n++) {
      const pattern = Array.from({ length: r.int(1, 4) }, () => r.pick(LITERALS)).join("/");
      const letters = [...pattern].flatMap((c, i) => (/[a-z]/i.test(c) ? [i] : []));
      const at = r.pick(letters);
      const ch = pattern[at];
      const flipped =
        pattern.slice(0, at) +
        (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()) +
        pattern.slice(at + 1);
      expect(matchPattern(pattern, pattern, { ignoreCase: false }), label).toBe(true);
      expect(matchPattern(pattern, flipped, { ignoreCase: false }), `${label}: ${flipped}`).toBe(
        false,
      );
      expect(matchPattern(pattern, flipped, { ignoreCase: true }), `${label}: ${flipped}`).toBe(
        true,
      );
    }
  });
});
