/**
 * S-003 (#374): the gate comment's marker, visible body, parse and trust
 * (specification §5.3, §8.6; D-27, D-37, D-51, D-53, D-58). MU-30 to MU-39 of
 * `workstream/test-plan-merge-gate-release-1.md` with the decided results of
 * its "Resolutions (v1.1)" table (A-5, A-14, A-16, A-17, A-18). The score's
 * figures are S-005's; only the line's form is pinned here.
 *
 * Acceptance criteria of S-003 to cases in this file:
 * - AC-3 (marker on line 1, body of §8.6; parse returns the same fields):
 *   "render golden" (MU-30), "round trip" (MU-31), "injection" (MU-37)
 * - AC-4 (`path=fleet` only from `<fleet_app>[bot]`, `path=fallback` only from a writer,
 *   `github-actions[bot]` never): "trust" (MU-32)
 * - AC-5 (any trusted `merge-gate:v<N>` answers its request; not `v1` is outcome unknown):
 *   "versions"; the fallback's reading is in `path-rules.test.ts`
 * - AC-11 (states the path and the fallback's reason; protection notice on 403 or 404):
 *   "fallback reason" (MU-33), "protection notice" (MU-34), FX-77 below
 * - AC-10 (rules refusal answered as `not-merged`, condition `rules`, door `none`): "rules refusal"
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GATE_OUTCOMES,
  answersTo,
  gateCommentFor,
  parseGateComment,
  renderGateComment,
  renderMarker,
  trustedGateComment,
  type GateCommentInput,
  type GateMarker,
} from "#core/merge-gate/comment.js";
import { decideGate } from "#core/merge-gate/decide.js";
import { serializeRules, type MergeGateRules } from "#core/merge-gate/rules.js";
import type { GateSnapshot, IssueComment, Permissions } from "#core/merge-gate/snapshot.js";

const BASE = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../fixtures/merge-gate/cases/_base.json"), "utf8"),
) as { rules: MergeGateRules; snapshot: GateSnapshot & { request: IssueComment }; now: string };

const HEAD = "4f9c2e7a1b3d5f6081a2c4e6f8b0d1e3a5c7e9f1";
const FLEET = "dev-tasks-fleet";
const PERMS: Permissions = { coordinator: "write", owner: "admin", reader: "read" };

const marker = (over: Partial<GateMarker> = {}): GateMarker => ({
  request: 9001,
  door: "documentation",
  sha: HEAD,
  outcome: "not-merged",
  path: "fleet",
  ...over,
});

const input = (over: Partial<GateCommentInput> = {}): GateCommentInput => ({
  marker: marker(),
  failed: null,
  detail: `every condition holds at ${HEAD.slice(0, 7)}`,
  conditions: [],
  fallback_reason: null,
  forced_shadow: false,
  score: null,
  protection_notice: false,
  branch_delete_error: null,
  ...over,
});

const gateComment = (body: string, login: string, id = 1): IssueComment => ({
  id,
  user: { login },
  body,
  created_at: "2026-12-20T11:40:00Z",
});

describe("render golden (MU-30, MU-35; §5.3, §8.6)", () => {
  it("renders the marker on line 1, the headline, the detail and the table in order", () => {
    const body = renderGateComment(
      input({
        marker: marker({ outcome: "not-merged", path: "fallback" }),
        failed: "checks",
        detail: "checks: check test concluded failure",
        fallback_reason: "fleet silent 31 minutes",
        protection_notice: true,
        conditions: [
          { name: "files", pass: true, detail: "documentation door" },
          { name: "state", pass: true, detail: "open, ready and mergeable into main" },
          { name: "checks", pass: false, detail: "check test concluded failure" },
          { name: "review", pass: true, detail: "no reviewer verdict at 4f9c2e7" },
          { name: "hold", pass: true, detail: "no hold on issue #7" },
          { name: "request", pass: true, detail: "the request names the head commit 4f9c2e7" },
        ],
      }),
    );
    expect(body).toBe(
      [
        `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=not-merged path=fallback -->`,
        "**Merge gate: not merged: checks** · documentation door · `4f9c2e7` · local fallback: fleet silent 31 minutes",
        "",
        "checks: check test concluded failure",
        "",
        "| Condition | Result |",
        "| --------- | ------ |",
        "| files | pass: documentation door |",
        "| state | pass: open, ready and mergeable into main |",
        "| checks | **fail**: check test concluded failure |",
        "| review | pass: no reviewer verdict at 4f9c2e7 |",
        "| hold | pass: no hold on issue #7 |",
        "| request | pass: the request names the head commit 4f9c2e7 |",
        "",
        "Note: no server-side protection found, or not readable with this credential.",
        "",
      ].join("\n"),
    );
  });

  it("a refusal names the failed condition in the first visible line (MU-35)", () => {
    const body = renderGateComment(
      input({ marker: marker({ outcome: "would-not-merge" }), failed: "review" }),
    );
    expect(body.split("\n")[1]).toMatch(/^\*\*Merge gate: would not merge: review\*\*/);
  });

  it.each([
    ["merged", "merged"],
    ["not-merged", "not merged"],
    ["would-merge", "would merge"],
    ["would-not-merge", "would not merge"],
    ["no-door", "no door"],
    ["error", "error"],
  ] as const)("outcome %s reads %j", (outcome, words) => {
    const body = renderGateComment(input({ marker: marker({ outcome }) }));
    expect(body.split("\n")[1]).toContain(`**Merge gate: ${words}**`);
  });

  it("door none reads as no door; the path reads fleet", () => {
    const body = renderGateComment(input({ marker: marker({ door: "none", outcome: "no-door" }) }));
    expect(body.split("\n")[1]).toBe("**Merge gate: no door** · no door · `4f9c2e7` · fleet");
  });

  it("the forced-shadow sentence appears only when the standard door was forced (MU-36)", () => {
    const forced = renderGateComment(
      input({ marker: marker({ door: "standard", outcome: "would-merge" }), forced_shadow: true }),
    );
    expect(forced).toContain(
      "The standard door is set to on and is evaluated as shadow in release 1.",
    );
    const plain = renderGateComment(
      input({ marker: marker({ door: "standard", outcome: "would-merge" }) }),
    );
    expect(plain).not.toContain("evaluated as shadow");
  });

  it("a failed branch delete is reported and the outcome stays merged", () => {
    const body = renderGateComment(
      input({
        marker: marker({ outcome: "merged" }),
        branch_delete_error: "Reference does not exist",
      }),
    );
    expect(body.split("\n")[1]).toContain("**Merge gate: merged**");
    expect(body).toContain("Note: the head branch was not deleted: Reference does not exist");
  });

  it("refuses to render a marker that would not parse back", () => {
    expect(() => renderMarker(marker({ sha: "4f9c2e7" }))).toThrow();
    expect(() => renderMarker(marker({ request: 0 }))).toThrow();
    expect(() => renderMarker(marker({ request: 1.5 }))).toThrow();
    expect(() => renderGateComment(input({ marker: marker({ path: "fallback" }) }))).toThrow(
      /fallback reason/,
    );
  });
});

describe("round trip (MU-31; S-003 AC-3)", () => {
  const doors = ["documentation", "standard", "none"] as const;
  const paths = ["fleet", "fallback"] as const;
  const all = GATE_OUTCOMES.flatMap((outcome) =>
    doors.flatMap((door) => paths.map((path) => marker({ outcome, door, path }))),
  );

  it("enumerates the 36 combinations", () => {
    expect(all).toHaveLength(36);
  });

  it.each(all.map((m) => [`${m.outcome} ${m.door} ${m.path}`, m] as const))(
    "%s parses back to the same fields",
    (_n, m) => {
      const body = renderGateComment(
        input({ marker: m, fallback_reason: m.path === "fallback" ? "fleet error" : null }),
      );
      expect(parseGateComment(body)).toEqual({ known: true, version: 1, marker: m });
    },
  );

  it("a 64-hex sha and a large comment id round-trip (D-53)", () => {
    const m = marker({ sha: "ab".repeat(32), request: 2_634_000_123_456 });
    expect(parseGateComment(renderGateComment(input({ marker: m })))).toEqual({
      known: true,
      version: 1,
      marker: m,
    });
  });

  it("an upper-case sha is written in lower case", () => {
    const body = renderGateComment(input({ marker: marker({ sha: HEAD.toUpperCase() }) }));
    expect(body.split("\n")[0]).toContain(`sha=${HEAD} `);
  });
});

describe("versions (D-53, S-003 AC-5)", () => {
  it.each([
    [
      "<!-- merge-gate:v2 request=9001 door=documentation outcome=merged path=fleet extra=1 -->",
      { known: false, version: 2, request: 9001, path: "fleet" },
    ],
    ["<!-- merge-gate:v10 request=77 -->", { known: false, version: 10, request: 77, path: null }],
    ["<!-- merge-gate:v3 -->", { known: false, version: 3, request: null, path: null }],
    [
      `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged-ish path=fleet -->`,
      { known: false, version: 1, request: 9001, path: "fleet" },
    ],
    [
      `<!-- merge-gate:v1 request=9001 request=9002 door=documentation sha=${HEAD} outcome=merged path=fleet -->`,
      { known: false, version: 1, request: 9001, path: "fleet" },
    ],
    [
      `<!-- merge-gate:v1 request=9001 sha=${HEAD} outcome=merged path=fleet -->`,
      { known: false, version: 1, request: 9001, path: "fleet" },
    ],
    [
      `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD.slice(0, 39)} outcome=merged path=fleet -->`,
      { known: false, version: 1, request: 9001, path: "fleet" },
    ],
    [
      `<!-- merge-gate:v1 request=9001 door=Documentation sha=${HEAD} outcome=merged path=fleet -->`,
      { known: false, version: 1, request: 9001, path: "fleet" },
    ],
    [
      `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fleet extra=1 -->`,
      { known: false, version: 1, request: 9001, path: "fleet" },
    ],
  ])("%s is an answer with an unknown outcome", (line, expected) => {
    expect(parseGateComment(`${line}\nbody`)).toEqual(expected);
  });

  // D-67: v1 fields in any order, the sha in any case; the gate writes the canonical form.
  it.each([
    `<!-- merge-gate:v1 door=documentation request=9001 sha=${HEAD} outcome=merged path=fallback -->`,
    `<!-- merge-gate:v1 path=fallback outcome=merged sha=${HEAD} door=documentation request=9001 -->`,
    `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD.toUpperCase()} outcome=merged path=fallback -->`,
    `<!-- merge-gate:v1  request=9001\tdoor=documentation sha=${HEAD} outcome=merged path=fallback  -->`,
  ])("%s is read as a known v1 marker (D-67)", (line) => {
    const m = marker({ outcome: "merged", path: "fallback" });
    expect(parseGateComment(`${line}\nbody`)).toEqual({ known: true, version: 1, marker: m });
    expect(renderMarker(parseGateComment(line)!.known ? m : m)).toBe(
      `<!-- merge-gate:v1 request=9001 door=documentation sha=${HEAD} outcome=merged path=fallback -->`,
    );
  });

  it.each([
    ["on line 2", `hello\n${renderMarker(marker())}`],
    ["in a quote", `> ${renderMarker(marker())}`],
    ["in a fence", "```\n" + renderMarker(marker()) + "\n```"],
    ["after spaces", `  ${renderMarker(marker())}`],
    ["the hold marker", `<!-- merge-gate-hold:v1 sha=${HEAD} -->`],
    ["a version that is not a number", "<!-- merge-gate:vX request=1 -->"],
    ["another tool's marker", "<!-- code-review-agent:v1 run=r sha=" + HEAD + " -->"],
    ["empty", ""],
  ])("%s is not a gate comment", (_n, body) => {
    expect(parseGateComment(body)).toBeNull();
  });

  it("a CRLF first line parses", () => {
    expect(parseGateComment(`${renderMarker(marker())}\r\nbody`)).toMatchObject({ known: true });
  });
});

describe("trust (MU-32; §5.3, D-51, S-003 AC-4)", () => {
  const fleetBody = renderMarker(marker({ path: "fleet" }));
  const fallbackBody = renderMarker(marker({ path: "fallback" }));

  it.each([
    ["path=fleet from the fleet App", fleetBody, `${FLEET}[bot]`, true],
    ["path=fleet from a writer", fleetBody, "coordinator", false],
    ["path=fleet from another App", fleetBody, "other-app[bot]", false],
    ["path=fleet from github-actions[bot]", fleetBody, "github-actions[bot]", false],
    ["path=fleet from the slug without [bot]", fleetBody, FLEET, false],
    ["path=fleet from the bot in another case", fleetBody, "Dev-Tasks-Fleet[bot]", false],
    ["path=fallback from a writer", fallbackBody, "coordinator", true],
    ["path=fallback from an admin", fallbackBody, "owner", true],
    ["path=fallback from a reader (forged)", fallbackBody, "reader", false],
    ["path=fallback from a stranger", fallbackBody, "stranger", false],
    ["path=fallback from the fleet App", fallbackBody, `${FLEET}[bot]`, false],
    ["path=fallback from github-actions[bot]", fallbackBody, "github-actions[bot]", false],
  ])("%s is trusted: %s", (_n, body, login, ok) => {
    const got = trustedGateComment(gateComment(body, login), FLEET, PERMS);
    expect(got !== null).toBe(ok);
  });

  it("with fleet_app null no path=fleet comment is trusted", () => {
    expect(trustedGateComment(gateComment(fleetBody, `${FLEET}[bot]`), null, PERMS)).toBeNull();
    expect(trustedGateComment(gateComment(fleetBody, "null[bot]"), null, PERMS)).toBeNull();
  });

  it("an unknown version without a path is trusted from the fleet App or a writer only", () => {
    const body = "<!-- merge-gate:v2 request=9001 -->";
    expect(trustedGateComment(gateComment(body, `${FLEET}[bot]`), FLEET, PERMS)).not.toBeNull();
    expect(trustedGateComment(gateComment(body, "coordinator"), FLEET, PERMS)).not.toBeNull();
    expect(trustedGateComment(gateComment(body, "reader"), FLEET, PERMS)).toBeNull();
    expect(trustedGateComment(gateComment(body, "github-actions[bot]"), FLEET, PERMS)).toBeNull();
  });

  it("answersTo keeps the trusted answers to one request only, newest first", () => {
    const list = [
      {
        ...gateComment(
          renderMarker(marker({ request: 9001, outcome: "error" })),
          `${FLEET}[bot]`,
          1,
        ),
        created_at: "2026-12-20T11:40:00Z",
      },
      {
        ...gateComment(renderMarker(marker({ request: 9001, path: "fallback" })), "coordinator", 2),
        created_at: "2026-12-20T11:45:00Z",
      },
      gateComment(renderMarker(marker({ request: 8000 })), `${FLEET}[bot]`, 3),
      gateComment(renderMarker(marker({ request: 9001, path: "fallback" })), "reader", 4),
      gateComment("<!-- merge-gate:v2 request=9001 path=fleet -->", `${FLEET}[bot]`, 5),
    ];
    expect(answersTo(9001, list, FLEET, PERMS).map((a) => a.comment.id)).toEqual([2, 5, 1]);
  });
});

describe("injection (MU-37, security-negative)", () => {
  it.each([
    "docs/x-->.md",
    `docs/<!-- merge-gate:v1 request=1 door=documentation sha=${HEAD} outcome=merged path=fleet -->.md`,
    "docs/a\nb.md",
    "docs/a\r\n<!-- merge-gate:v1 -->.md",
    "docs/a|b.md",
    "docs/`a`.md",
    "docs/@llipe.md",
    "docs/**bold**_x_[link](http://x).md",
  ])("a hostile file name %j keeps one marker, six rows and no live mention", (name) => {
    const m = marker({ outcome: "no-door", door: "none" });
    const detail = `${name} is outside every door (docs/runbooks/**)`;
    const body = renderGateComment(
      input({
        marker: m,
        failed: "files",
        detail,
        conditions: [
          { name: "files", pass: false, detail },
          { name: "state", pass: true, detail: "ok" },
          { name: "checks", pass: true, detail: "ok" },
          { name: "review", pass: true, detail: "ok" },
          { name: "hold", pass: true, detail: "ok" },
          { name: "request", pass: true, detail: "ok" },
        ],
      }),
    );
    const lines = body.split("\n");
    expect(lines.filter((l) => l.includes("<!--"))).toEqual([lines[0]]);
    expect(lines.filter((l) => l.includes("-->"))).toEqual([lines[0]]);
    expect(parseGateComment(body)).toEqual({ known: true, version: 1, marker: m });
    expect(lines.filter((l) => l.startsWith("| ") && !l.startsWith("| ---")).length).toBe(7);
    for (const row of lines.filter((l) => l.startsWith("| "))) {
      expect(row.replace(/\\\|/g, "").split("|").length, row).toBe(4);
    }
    expect(body).not.toMatch(/(^|[^\w&#])@llipe/);
  });
});

describe("no mention, no cross-reference, no control character (S-004 hardening)", () => {
  const render = (detail: string) =>
    renderGateComment(
      input({
        failed: "checks",
        detail,
        conditions: [{ name: "checks", pass: false, detail }],
      }),
    );
  const visible = (body: string) => body.split("\n").slice(1).join("\n");

  it.each([
    ["@llipe please look", /@[A-Za-z0-9]/],
    ["@org/team", /@[A-Za-z0-9]/],
    ["see #12", /#\d/],
    ["see llipe/dev-tasks#375", /#\d/],
    ["see GH-12 and gh-13", /GH-\d/i],
  ])("%j renders without a live reference", (detail, live) => {
    const body = visible(render(detail));
    expect(body).not.toMatch(live);
    expect(body).not.toContain("&#64;");
  });

  it("a mention is broken by a zero-width space, which GitHub does not link", () => {
    expect(render("check @llipe")).toContain("@\u200bllipe");
    expect(render("issue #7")).toContain("#\u200b7");
  });

  it.each([
    ["bidirectional override", "a\u202eb"],
    ["bidirectional isolate", "a\u2066b\u2069"],
    ["left-to-right and right-to-left marks", "a\u200eb\u200f"],
    ["Arabic letter mark", "a\u061cb"],
    ["C1 next line", "a\u0085b"],
    ["C1 control", "a\u009bb"],
    ["C0 escape", "a\u001bb"],
  ])("%s is removed from the comment", (_n, detail) => {
    const body = render(detail);
    expect(body).not.toMatch(
      /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\u061c]/,
    );
    expect(parseGateComment(body)).toMatchObject({ known: true });
  });
});

describe("fallback reason (MU-33; FR-32, D-22)", () => {
  it.each(["fleet silent 31 minutes", "fleet error"])("reads local fallback: %s", (reason) => {
    const body = renderGateComment(
      input({ marker: marker({ path: "fallback", outcome: "merged" }), fallback_reason: reason }),
    );
    expect(body.split("\n")[1]).toMatch(new RegExp(`· local fallback: ${reason}$`));
  });
});

describe("protection notice (MU-34; D-27, D-58)", () => {
  it("is present only when the protection read returned 403 or 404", () => {
    const line = "Note: no server-side protection found, or not readable with this credential.";
    expect(renderGateComment(input({ protection_notice: true }))).toContain(line);
    expect(renderGateComment(input({ protection_notice: false }))).not.toContain(line);
  });
});

describe("score line (MU-38; §8.6, D-52 form only)", () => {
  const score = { clean: 12, since: "2026-12-01", met: false };
  it("is rendered on shadow verdicts only", () => {
    for (const outcome of GATE_OUTCOMES) {
      const body = renderGateComment(input({ marker: marker({ outcome }), score }));
      const shadow = outcome === "would-merge" || outcome === "would-not-merge";
      expect(body.includes("Score, documentation door:"), outcome).toBe(shadow);
    }
  });

  it("reads as §8.6, with the zero form carrying no date", () => {
    const shadow = marker({ outcome: "would-merge" });
    expect(renderGateComment(input({ marker: shadow, score }))).toContain(
      "Score, documentation door: 12 clean since 2026-12-01. Bar: 30 clean over 14 days. not met.",
    );
    expect(
      renderGateComment(
        input({ marker: shadow, score: { clean: 31, since: "2026-11-01", met: true } }),
      ),
    ).toContain("31 clean since 2026-11-01. Bar: 30 clean over 14 days. met.");
    expect(
      renderGateComment(input({ marker: shadow, score: { clean: 0, since: null, met: false } })),
    ).toContain("Score, documentation door: 0 clean. Bar: 30 clean over 14 days. not met.");
  });

  it("D-75: an unavailable score reads `Score: unavailable (<reason>)`, with no count and no bar", () => {
    const shadow = marker({ outcome: "would-not-merge" });
    const body = renderGateComment(
      input({ marker: shadow, failed: "hold", score: { unavailable: "HTTP 502: Bad Gateway" } }),
    );
    expect(body).toContain("\nScore: unavailable (HTTP 502: Bad Gateway)\n");
    expect(body).not.toContain("Bar:");
    expect(body).not.toContain("clean");
  });

  it("D-75: the reason is GitHub's text, escaped onto one line", () => {
    const body = renderGateComment(
      input({
        marker: marker({ outcome: "would-merge" }),
        score: { unavailable: "boom\n| x | y |\n@owner #5" },
      }),
    );
    const line = body.split("\n").find((l) => l.startsWith("Score: unavailable ("))!;
    expect(line).toBeDefined();
    expect(line).not.toContain("@owner");
    expect(line).toContain("\\|");
    expect(body.split("\n").filter((l) => l.startsWith("| x"))).toEqual([]);
  });
});

describe("no secret (MU-39)", () => {
  const saved = process.env.GH_TOKEN;
  afterEach(() => {
    if (saved === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = saved;
  });

  it("a rendered comment never carries the token", () => {
    process.env.GH_TOKEN = "ghs_SENTINEL_0123456789";
    expect(renderGateComment(input())).not.toContain("SENTINEL");
  });
});

describe("gateCommentFor: the comment a gate decision posts", () => {
  const gate = (over: { path?: "fleet" | "fallback"; now?: string; rulesText?: string } = {}) =>
    decideGate({
      rules_text: over.rulesText ?? serializeRules(BASE.rules),
      path: over.path ?? "fleet",
      snapshot: { ...BASE.snapshot, comments: [BASE.snapshot.request] },
      now: new Date(over.now ?? BASE.now),
    });

  it("FX-77: the protection line changes nothing else (D-27)", () => {
    const d = gate();
    const plain = renderGateComment(gateCommentFor(d, "merged", { protection_notice: false }));
    const noted = renderGateComment(gateCommentFor(d, "merged", { protection_notice: true }));
    expect(noted.startsWith(plain.trimEnd())).toBe(true);
    expect(noted).toContain("Note: no server-side protection found");
    expect(parseGateComment(noted)).toEqual(parseGateComment(plain));
  });

  it("a fallback merge states the path and its reason", () => {
    const d = gate({ path: "fallback", now: "2026-12-20T12:01:00Z" });
    const body = renderGateComment(gateCommentFor(d, "merged", { protection_notice: false }));
    expect(parseGateComment(body)).toEqual({
      known: true,
      version: 1,
      marker: {
        request: 9001,
        door: "documentation",
        sha: HEAD,
        outcome: "merged",
        path: "fallback",
      },
    });
    expect(body.split("\n")[1]).toContain("local fallback: fleet silent 31 minutes");
  });

  it("rules refusal: not-merged, condition rules, door none (S-003 AC-10)", () => {
    const d = gate({ rulesText: "{}" });
    const body = renderGateComment(gateCommentFor(d, "not-merged", { protection_notice: false }));
    expect(parseGateComment(body)).toMatchObject({
      marker: { door: "none", outcome: "not-merged", path: "fleet", request: 9001 },
    });
    expect(body.split("\n")[1]).toContain("**Merge gate: not merged: rules**");
    expect(body).toContain("version: is missing");
  });

  it("a merge reported as not-merged names state and GitHub's message (§8.5)", () => {
    const d = gate();
    expect(d.outcome).toBe("merge");
    const body = renderGateComment(
      gateCommentFor(d, "not-merged", {
        protection_notice: false,
        failed: "state",
        detail:
          "GitHub refused the merge: Head branch was modified. Review and try the merge again.",
      }),
    );
    expect(body.split("\n")[1]).toContain("**Merge gate: not merged: state**");
    expect(body).toContain("Head branch was modified");
  });

  it.each([
    ["without a condition", { detail: "GitHub refused the merge: x" }],
    ["without GitHub's message", { failed: "state" as const }],
    ["with an empty message", { failed: "state" as const, detail: "  " }],
    ["naming another condition", { failed: "checks" as const, detail: "GitHub refused: x" }],
  ])("a merge reported as not-merged %s is refused", (_n, extras) => {
    expect(() =>
      gateCommentFor(gate(), "not-merged", { protection_notice: false, ...extras }),
    ).toThrow(/state/);
  });

  it.each([
    ["merged", { failed: "state" as const }],
    ["merged", { detail: "something else" }],
    ["merged", { failed: null }],
  ])("extras cannot override the condition or detail of %s", (outcome, extras) => {
    expect(() =>
      gateCommentFor(gate(), outcome as "merged", { protection_notice: false, ...extras }),
    ).toThrow(/override/);
  });

  it("extras cannot override a refusal's condition", () => {
    const d = gate({ rulesText: "{}" });
    expect(() =>
      gateCommentFor(d, "not-merged", { protection_notice: false, failed: "state" }),
    ).toThrow(/override/);
  });

  it("refuses a decision that posts no comment", () => {
    const d = gate({ path: "fallback", now: "2026-12-20T11:40:00Z" });
    expect(d.outcome).toBe("wait");
    expect(() => gateCommentFor(d, "merged", { protection_notice: false })).toThrow();
  });
});

describe("the gate's own text (S-005 AC-8, S-004 review)", () => {
  const hold = (detail: string) =>
    renderGateComment(
      input({
        failed: "hold",
        detail: `hold: ${detail}`,
        conditions: [{ name: "hold", pass: false, detail }],
      }),
    );

  it("the hold issue's #N is not escaped, in the detail or the table", () => {
    const body = hold("merge-hold issue #7 is open with the label merge-hold");
    expect(body).toContain("\nhold: merge-hold issue #7 is open with the label merge-hold\n");
    expect(body).toContain(
      "| hold | **fail**: merge-hold issue #7 is open with the label merge-hold |",
    );
    expect(body).not.toContain("\u200b");
  });

  it("own text still loses line breaks, controls, table pipes and mentions", () => {
    const body = hold("merge-hold issue #7\n| forged | row | @llipe <!-- x -->\u202e");
    expect(body.split("\n").filter((l) => l.startsWith("| forged"))).toEqual([]);
    expect(body).not.toMatch(/\u202e/);
    expect(body).toContain("@\u200bllipe");
    expect(body.split("\n").filter((l) => l.includes("<!--")).length).toBe(1);
    expect(body).toContain("issue #7 \\| forged");
  });

  it("every other condition's detail, and a detail named by another condition, is escaped", () => {
    const body = renderGateComment(
      input({
        failed: "checks",
        detail: "checks: check see #7 concluded failure",
        conditions: [
          { name: "checks", pass: false, detail: "check see #7 concluded failure" },
          { name: "hold", pass: true, detail: "no hold on issue #7" },
        ],
      }),
    );
    expect(body).toContain("checks: check see #\u200b7 concluded failure");
    expect(body).toContain("| checks | **fail**: check see #\u200b7 concluded failure |");
    expect(body).toContain("| hold | pass: no hold on issue #7 |");
  });
});
