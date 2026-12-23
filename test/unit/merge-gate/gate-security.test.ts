/**
 * S-003 (#374) completion-gate QA: security-negative cases for the steps
 * before the door, through `decideGate` (specification §5.2, §5.3, §8.1,
 * §8.2, §8.6; D-22, D-48, D-51, D-53, D-55, D-58). Who may ask, whose answer
 * counts, and when the local fallback may act.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { decideGate } from "#core/merge-gate/decide.js";
import { parseGateComment, renderMarker, type GateMarker } from "#core/merge-gate/comment.js";
import { classifyMergeComment, hasWrite, selectRequest } from "#core/merge-gate/request.js";
import { serializeRules, type MergeGateRules } from "#core/merge-gate/rules.js";
import type { GateInput, GatePath, GateSnapshot, IssueComment } from "#core/merge-gate/snapshot.js";

const base = JSON.parse(
  readFileSync(join(__dirname, "../../fixtures/merge-gate/cases/_base.json"), "utf8"),
) as { rules: MergeGateRules; snapshot: GateSnapshot & { request: IssueComment }; now: string };

const HEAD = base.snapshot.pull_request.head_sha;
const FLEET = "dev-tasks-fleet";
const REQUEST: IssueComment = base.snapshot.request;
const CREATED = Date.parse(REQUEST.created_at);
const at = (ms: number) => new Date(CREATED + ms);
const MIN = 60_000;

function input(
  comments: IssueComment[],
  over: {
    path?: GatePath;
    now?: Date;
    rules?: Partial<MergeGateRules>;
    rules_text?: string | null;
  } = {},
): GateInput {
  const { request: _r, ...snapshot } = structuredClone(base.snapshot);
  return {
    rules_text:
      over.rules_text !== undefined
        ? over.rules_text
        : serializeRules({ ...base.rules, ...over.rules }),
    path: over.path ?? "fleet",
    snapshot: { ...snapshot, comments },
    now: over.now ?? new Date(base.now),
  };
}

function marker(over: Partial<GateMarker> = {}): string {
  return renderMarker({
    request: REQUEST.id,
    door: "documentation",
    sha: HEAD,
    outcome: "not-merged",
    path: "fleet",
    ...over,
  });
}

let nextId = 9100;
const comment = (
  login: string,
  body: string,
  created_at = "2026-12-20T11:31:00Z",
): IssueComment => ({
  id: nextId++,
  user: { login },
  body,
  created_at,
});

describe("who may ask (§5.2, D-51)", () => {
  it.each(["read", "triage", "none", "", "WRITE", "Admin", "pull", "push"])(
    "a request from an account with permission %j is not a request",
    (permission) => {
      const req = { ...REQUEST, user: { login: "someone" } };
      const g = input([req]);
      g.snapshot.permissions = { someone: permission };
      expect(decideGate(g)).toMatchObject({ outcome: "nothing", request: null });
    },
  );

  it.each(["github-actions[bot]", "dependabot[bot]", `${FLEET}[bot]`, "code-review-agent[bot]"])(
    "a request from %s is never a request, even listed with write",
    (login) => {
      const req = { ...REQUEST, user: { login } };
      const g = input([req]);
      g.snapshot.permissions = { [login]: "admin" };
      expect(decideGate(g)).toMatchObject({ outcome: "nothing", request: null });
      expect(hasWrite(login, { [login]: "admin" })).toBe(false);
    },
  );

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])(
    "a login named %s with no entry has no write permission",
    (login) => {
      expect(hasWrite(login, {})).toBe(false);
      expect(selectRequest([{ ...REQUEST, user: { login } }], {})).toBeNull();
    },
  );

  it.each([
    "/merge miss flaky deploy",
    "/merge unrelated outage upstream",
    "/merge miss",
    "/merge unrelated   ",
    "/merge\tmiss\tbad",
  ])("an owner note %j is never the request", (body) => {
    expect(classifyMergeComment(body)?.kind).not.toBe("request");
    const g = input([comment("owner", body, "2026-12-20T11:40:00Z")]);
    expect(decideGate(g)).toMatchObject({ outcome: "nothing", request: null });
  });

  it("an owner note newer than a request does not displace it", () => {
    const note = comment("owner", "/merge miss broke prod", "2026-12-20T11:50:00Z");
    expect(decideGate(input([REQUEST, note])).request?.id).toBe(REQUEST.id);
  });

  it.each([
    "> /merge 4f9c2e7",
    " /merge 4f9c2e7",
    "```\n/merge 4f9c2e7\n```",
    "please /merge 4f9c2e7",
    "/merged 4f9c2e7",
    "/MERGED 4f9c2e7",
  ])("%j is not a request", (body) => {
    expect(classifyMergeComment(body)).toBeNull();
    expect(decideGate(input([comment("coordinator", body)]))).toMatchObject({
      outcome: "nothing",
      request: null,
    });
  });

  it("a request whose first line is well formed but which carries more lines is malformed, not merged", () => {
    const req = { ...REQUEST, body: "/merge 4f9c2e7\n/merge 0000000" };
    const d = decideGate(input([req]));
    expect(d).toMatchObject({ outcome: "not-merged", failed: "request" });
  });

  it("an edited request is read as it now stands, and timed from its creation, never updated_at", () => {
    const req = { ...REQUEST, body: "/merge deadbee", updated_at: "2026-12-20T11:59:00Z" };
    const fleet = decideGate(input([req]));
    expect(fleet).toMatchObject({ outcome: "not-merged", failed: "request" });
    const fallback = decideGate(input([req], { path: "fallback", now: at(30 * MIN) }));
    expect(fallback).toMatchObject({
      outcome: "not-merged",
      failed: "request",
      fallback_reason: "fleet silent 30 minutes",
    });
  });
});

describe("whose answer counts (§5.3, D-51, D-53)", () => {
  it.each([
    ["a reader", "reader"],
    ["a stranger", "stranger"],
    ["github-actions[bot]", "github-actions[bot]"],
    ["another App", "evil-fleet[bot]"],
    ["a look-alike App", `${FLEET}-x[bot]`],
    ["the App slug without [bot]", FLEET],
    ["a writer", "coordinator"],
  ])("a path=fleet answer from %s does not answer the fleet path", (_what, login) => {
    const forged = comment(login, `${marker({ outcome: "not-merged" })}\nforged`);
    const d = decideGate(input([REQUEST, forged]));
    expect(d.outcome).toBe("merge");
  });

  it.each([
    ["a reader", "reader"],
    ["github-actions[bot]", "github-actions[bot]"],
    ["the fleet App", `${FLEET}[bot]`],
  ])("a path=fallback answer from %s, not a writer, does not stop the fallback", (_what, login) => {
    const forged = comment(login, `${marker({ path: "fallback", outcome: "not-merged" })}\nforged`);
    const d = decideGate(input([REQUEST, forged], { path: "fallback", now: at(31 * MIN) }));
    expect(d).toMatchObject({ outcome: "merge", fallback_reason: "fleet silent 31 minutes" });
  });

  it("a forged fleet error from a reader does not let the fallback act early", () => {
    const forged = comment("reader", marker({ outcome: "error" }));
    const d = decideGate(input([REQUEST, forged], { path: "fallback", now: at(5 * MIN) }));
    expect(d).toMatchObject({ outcome: "wait", minutes_remaining: 25 });
  });

  it("a fleet error forged by a writer (path=fleet) does not let the fallback act early", () => {
    const forged = comment("coordinator", marker({ outcome: "error" }));
    const d = decideGate(input([REQUEST, forged], { path: "fallback", now: at(5 * MIN) }));
    expect(d).toMatchObject({ outcome: "wait", minutes_remaining: 25 });
  });

  it.each([
    ["a quoted reply", (m: string) => `> ${m}`],
    ["a code block", (m: string) => "```\n" + m + "\n```"],
    ["an indented line", (m: string) => `    ${m}`],
    ["a second line", (m: string) => `ok\n${m}`],
    ["a leading blank line", (m: string) => `\n${m}`],
  ])("a fleet marker in %s, even from the fleet App, is no answer", (_what, wrap) => {
    const spoof = comment(`${FLEET}[bot]`, wrap(marker({ outcome: "not-merged" })));
    expect(parseGateComment(spoof.body)).toBeNull();
    expect(decideGate(input([REQUEST, spoof])).outcome).toBe("merge");
  });

  it("a merge-gate:v2 answer from the fleet counts as answered: the fallback does nothing, even late", () => {
    const v2 = comment(
      `${FLEET}[bot]`,
      `<!-- merge-gate:v2 request=${REQUEST.id} path=fleet outcome=error -->`,
    );
    const d = decideGate(input([REQUEST, v2], { path: "fallback", now: at(600 * MIN) }));
    expect(d.outcome).toBe("nothing");
    expect(d.detail).toContain("merge-gate:v2");
  });

  it("a merge-gate:v2 answer naming another request does not answer this one", () => {
    const v2 = comment(
      `${FLEET}[bot]`,
      `<!-- merge-gate:v2 request=${REQUEST.id + 1} path=fleet -->`,
    );
    expect(decideGate(input([REQUEST, v2])).outcome).toBe("merge");
  });

  it("a v1 error by the fleet for this request but at another sha still lets the fallback act", () => {
    const err = comment(`${FLEET}[bot]`, marker({ outcome: "error", sha: "a".repeat(40) }));
    const d = decideGate(input([REQUEST, err], { path: "fallback", now: at(1 * MIN) }));
    expect(d).toMatchObject({ outcome: "merge", fallback_reason: "fleet error" });
  });

  it.each(["not-merged", "would-not-merge", "would-merge", "merged", "no-door"] as const)(
    "after a fleet %s, followed by a fleet error, the fallback does nothing (a decision stands)",
    (outcome) => {
      const decision = comment(`${FLEET}[bot]`, marker({ outcome }), "2026-12-20T11:31:00Z");
      const err = comment(`${FLEET}[bot]`, marker({ outcome: "error" }), "2026-12-20T11:45:00Z");
      const d = decideGate(
        input([REQUEST, decision, err], { path: "fallback", now: at(60 * MIN) }),
      );
      expect(d.outcome).toBe("nothing");
    },
  );
});

describe("when the fallback may act (§8.2 step 3, D-22, D-55, D-58)", () => {
  const fallback = (ms: number, comments: IssueComment[] = [REQUEST]) =>
    decideGate(input(comments, { path: "fallback", now: at(ms) }));

  it.each([
    [0, 30],
    [1, 30],
    [29 * MIN, 1],
    [30 * MIN - 1, 1],
  ])("at %i ms after the request it waits %i minutes", (ms, remaining) => {
    expect(fallback(ms)).toMatchObject({
      outcome: "wait",
      minutes_remaining: remaining,
      door: null,
    });
  });

  it("at exactly the threshold it acts", () => {
    expect(fallback(30 * MIN)).toMatchObject({
      outcome: "merge",
      fallback_reason: "fleet silent 30 minutes",
    });
  });

  it("a future-dated request (clock skew) waits for the full silence plus the skew", () => {
    expect(fallback(-10 * MIN)).toMatchObject({ outcome: "wait", minutes_remaining: 40 });
  });

  it("a request with an unreadable creation time is never acted on by the fallback", () => {
    const req = { ...REQUEST, created_at: "not a date" };
    expect(
      decideGate(input([req], { path: "fallback", now: new Date("2030-01-01T00:00:00Z") })),
    ).toMatchObject({
      outcome: "nothing",
    });
  });

  it("the threshold is the rules file's, not a default", () => {
    const g = input([REQUEST], {
      path: "fallback",
      now: at(5 * MIN),
      rules: { fleet_silence_minutes: 5 },
    });
    expect(decideGate(g)).toMatchObject({
      outcome: "merge",
      fallback_reason: "fleet silent 5 minutes",
    });
    const early = input([REQUEST], {
      path: "fallback",
      now: at(4 * MIN),
      rules: { fleet_silence_minutes: 5 },
    });
    expect(decideGate(early)).toMatchObject({ outcome: "wait", minutes_remaining: 1 });
  });

  it("a newer request restarts the silence: an older answered request does not lend its age", () => {
    const old = { ...REQUEST, id: 8000, created_at: "2026-12-20T10:00:00Z" };
    const fresh = { ...REQUEST, id: 9001, created_at: "2026-12-20T11:30:00Z" };
    const d = decideGate(input([old, fresh], { path: "fallback", now: at(10 * MIN) }));
    expect(d).toMatchObject({ outcome: "wait", minutes_remaining: 20 });
    expect(d.request?.id).toBe(9001);
  });

  it("on a standard-door pull request the fallback does nothing, before or after the silence", () => {
    const files = [{ filename: "src/app.ts" }];
    for (const ms of [31 * MIN, 600 * MIN]) {
      const g = input([REQUEST], { path: "fallback", now: at(ms) });
      g.snapshot.files = files as never;
      g.snapshot.pull_request = { ...g.snapshot.pull_request, changed_files: 1 };
      const d = decideGate(g);
      expect(d.outcome).toBe("nothing");
      expect(d.conditions).toEqual([]);
    }
  });

  it("with the documentation door off the fallback does nothing", () => {
    const g = input([REQUEST], {
      path: "fallback",
      now: at(31 * MIN),
      rules: {
        doors: {
          ...base.rules.doors,
          documentation: { ...base.rules.doors.documentation, mode: "off" },
        },
      },
    });
    expect(decideGate(g).outcome).toBe("nothing");
  });
});

describe("the rules refusal is posted once (§8.1, D-48, spec 'not repeated for the same request')", () => {
  it("an invalid file with a readable fleet_app: the fleet's earlier refusal is recognised", () => {
    const text = serializeRules({ ...base.rules, fleet_silence_minutes: 1 });
    const earlier = comment(`${FLEET}[bot]`, marker({ door: "none", outcome: "not-merged" }));
    expect(decideGate(input([REQUEST, earlier], { rules_text: text }))).toMatchObject({
      outcome: "nothing",
      failed: "rules",
    });
  });

  it("a forged earlier refusal from a reader does not silence the refusal", () => {
    const text = serializeRules({ ...base.rules, fleet_silence_minutes: 1 });
    const forged = comment("reader", marker({ door: "none", outcome: "not-merged" }));
    expect(decideGate(input([REQUEST, forged], { rules_text: text }))).toMatchObject({
      outcome: "not-merged",
      failed: "rules",
    });
  });
});

describe("the gate comment's untrusted text (§8.6)", () => {
  it("round-trips every door, outcome and path, 40- and 64-character shas", () => {
    for (const door of ["documentation", "standard", "none"] as const)
      for (const outcome of [
        "merged",
        "not-merged",
        "would-merge",
        "would-not-merge",
        "no-door",
        "error",
      ] as const)
        for (const path of ["fleet", "fallback"] as const)
          for (const sha of [HEAD, "B".repeat(64)]) {
            const m: GateMarker = { request: Number.MAX_SAFE_INTEGER, door, sha, outcome, path };
            expect(parseGateComment(renderMarker(m))).toEqual({
              known: true,
              version: 1,
              marker: { ...m, sha: sha.toLowerCase() },
            });
          }
  });

  it("a request id beyond the safe integers is no v1 answer and names no request", () => {
    const line = marker().replace(`request=${REQUEST.id}`, "request=9999999999999999");
    expect(parseGateComment(line)).toMatchObject({ known: false, request: null });
  });
});
