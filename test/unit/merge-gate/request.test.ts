/**
 * S-003 (#374): request selection and owner notes (specification §5.2, §5.4,
 * §8.2; D-18, D-41, D-44, D-51, D-58). MU-23 to MU-29 of
 * `workstream/test-plan-merge-gate-release-1.md`, with the decided results of
 * its "Resolutions (v1.1)" table: write access comes from the collaborator
 * permission endpoint (`admin`, `maintain`, `write`; D-51), not from
 * `author_association`, so MU-29's association matrix becomes a permission
 * matrix here.
 *
 * Acceptance criteria of S-003 to cases in this file:
 * - AC-1 (newest request by form and author; others ignored): "selectRequest" (MU-25, MU-29)
 * - AC-2 (well formed is `/merge <7 to 64 hex>`, any case): "requestedSha" (MU-23, MU-24, MU-27)
 * - AC-4 (`github-actions[bot]` never trusted): "hasWrite"
 * - AC-12 (owner notes are not requests; without a reason ignored): "owner notes" (MU-26)
 */
import { describe, it, expect } from "vitest";
import {
  classifyMergeComment,
  hasWrite,
  loginsToCheck,
  ownerNotes,
  REQUEST_FORM,
  requestedSha,
  selectRequest,
} from "#core/merge-gate/request.js";
import type { IssueComment, Permissions } from "#core/merge-gate/snapshot.js";

const HEAD = "4f9c2e7a1b3d5f6081a2c4e6f8b0d1e3a5c7e9f1";

let nextId = 100;
function comment(
  body: string,
  opts: { login?: string; at?: string; id?: number; updated?: string } = {},
): IssueComment {
  return {
    id: opts.id ?? nextId++,
    user: { login: opts.login ?? "coordinator" },
    body,
    created_at: opts.at ?? "2026-12-20T11:30:00Z",
    ...(opts.updated !== undefined ? { updated_at: opts.updated } : {}),
  };
}

const WRITERS: Permissions = {
  coordinator: "write",
  owner: "admin",
  lead: "maintain",
  reader: "read",
  triager: "triage",
  nobody: "none",
};

describe("classifyMergeComment (§5.2, §5.4)", () => {
  it.each([
    ["/merge 4f9c2e7", "request"],
    ["/merge", "request"],
    ["/merge\r\nthanks", "request"],
    ["/merge please", "request"],
    ["/merge 4f9c2e7 now", "request"],
    ["/merge\t4f9c2e7", "request"],
    ["/merge missing", "request"],
    ["/merge miss flaky docs", "note"],
    ["/merge unrelated runner outage", "note"],
    ["/merge miss", "ignored"],
    ["/merge unrelated   ", "ignored"],
    ["/merge miss\nreason on line two", "ignored"],
    ["/merged", null],
    ["/mergeit 4f9c2e7", null],
    // D-68: the keyword and the note words are matched without regard to case.
    ["/MERGE 4f9c2e7", "request"],
    ["/Merge", "request"],
    ["/MERGE MISS flaky docs", "note"],
    ["/merge Unrelated runner outage", "note"],
    ["/Merge MISS", "ignored"],
    ["/MERGED 4f9c2e7", null],
    ["/\u017fmerge 4f9c2e7", null],
    ["/mer\u212Ae 4f9c2e7", null],
    [" /merge 4f9c2e7", null],
    ["> /merge 4f9c2e7", null],
    ["```\n/merge 4f9c2e7\n```", null],
    ["\uff0fmerge 4f9c2e7", null],
    ["\u200b/merge 4f9c2e7", null],
    ["thanks\n/merge 4f9c2e7", null],
    ["", null],
  ])("%j is %s", (body, kind) => {
    expect(classifyMergeComment(body)?.kind ?? null).toBe(kind);
  });

  it("a note word in any case is reported in lower case (D-68)", () => {
    expect(classifyMergeComment("/MERGE Miss flaky docs")).toEqual({
      kind: "note",
      note: "miss",
      reason: "flaky docs",
    });
    expect(classifyMergeComment("/Merge UNRELATED outage")).toMatchObject({ note: "unrelated" });
  });

  it("an owner note carries its kind and its trimmed reason", () => {
    expect(classifyMergeComment("/merge miss  flaky docs  \r\nmore")).toEqual({
      kind: "note",
      note: "miss",
      reason: "flaky docs",
    });
    expect(classifyMergeComment("/merge unrelated runner outage")).toEqual({
      kind: "note",
      note: "unrelated",
      reason: "runner outage",
    });
  });
});

describe("requestedSha (MU-23, MU-24, MU-27; §5.2, D-44, D-58)", () => {
  it.each([
    ["/merge 4f9c2e7", "4f9c2e7"],
    [`/merge ${HEAD}`, HEAD],
    [`/merge ${"a".repeat(64)}`, "a".repeat(64)],
    ["/merge 4F9C2E7A1B", "4f9c2e7a1b"],
    ["/MERGE 4f9c2e7", "4f9c2e7"],
    ["/Merge 4F9C2E7", "4f9c2e7"],
    ["/merge 4f9c2e7\r\n", "4f9c2e7"],
    ["/merge 4f9c2e7  ", "4f9c2e7"],
    ["/merge\t4f9c2e7", "4f9c2e7"],
  ])("%j names %s", (body, sha) => {
    expect(requestedSha(body)).toEqual({ ok: true, sha });
  });

  it.each([
    ["/merge", true],
    ["/merge   ", true],
    ["/MERGE", true],
    ["/merge 4f9c2e", false],
    [`/merge ${"a".repeat(65)}`, false],
    ["/merge zzzzzzz", false],
    ["/merge please", false],
    ["/merge 4f9c2e7 now", false],
    ["/merge 4f9c2e7\nthanks", false],
    ["/merge 4f9c2e7\u200b", false],
    ["/merge 4f9c2e7 && rm -rf /", false],
  ])("%j is malformed (bare: %s)", (body, bare) => {
    expect(requestedSha(body)).toEqual({ ok: false, bare });
  });

  it("the form to use is /merge <sha>", () => {
    expect(REQUEST_FORM).toBe("/merge <sha>");
  });
});

describe("hasWrite (D-51)", () => {
  it.each([
    ["owner", true],
    ["lead", true],
    ["coordinator", true],
    ["reader", false],
    ["triager", false],
    ["nobody", false],
    ["stranger", false],
  ])("%s has write: %s", (login, ok) => {
    expect(hasWrite(login, WRITERS)).toBe(ok);
  });

  it("an App account is never a writer, github-actions[bot] included", () => {
    const perms: Permissions = { "github-actions[bot]": "admin", "dev-tasks-fleet[bot]": "write" };
    expect(hasWrite("github-actions[bot]", perms)).toBe(false);
    expect(hasWrite("dev-tasks-fleet[bot]", perms)).toBe(false);
  });

  it("a login that names an Object.prototype key is not a writer", () => {
    for (const login of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(hasWrite(login, {}), login).toBe(false);
    }
  });

  it("the permission value compares exactly", () => {
    expect(hasWrite("x", { x: "Write" })).toBe(false);
    expect(hasWrite("x", { x: " write" })).toBe(false);
  });
});

describe("selectRequest (MU-25, MU-29; §8.2 step 1, PRD AC-7)", () => {
  it("returns null when there is no request", () => {
    expect(selectRequest([], WRITERS)).toBeNull();
    expect(selectRequest([comment("LGTM")], WRITERS)).toBeNull();
  });

  it.each([
    ["owner", true],
    ["lead", true],
    ["coordinator", true],
    ["reader", false],
    ["triager", false],
    ["nobody", false],
    ["stranger", false],
    ["github-actions[bot]", false],
  ])("a request from %s is selected: %s", (login, ok) => {
    const c = comment("/merge 4f9c2e7", { login });
    expect(selectRequest([c], WRITERS)).toEqual(ok ? c : null);
  });

  it("the newest request wins, even when it is stale (S-003 edge)", () => {
    const valid = comment("/merge 4f9c2e7", { at: "2026-12-20T11:00:00Z" });
    const stale = comment("/merge 0d1e3a5", { at: "2026-12-20T11:10:00Z" });
    expect(selectRequest([stale, valid], WRITERS)).toBe(stale);
    expect(selectRequest([valid, stale], WRITERS)).toBe(stale);
  });

  it("a newer request from a reader leaves the older valid one selected", () => {
    const valid = comment("/merge 4f9c2e7", { at: "2026-12-20T11:00:00Z" });
    const reader = comment("/merge 4f9c2e7", { at: "2026-12-20T11:10:00Z", login: "reader" });
    expect(selectRequest([reader, valid], WRITERS)).toBe(valid);
  });

  it("a newer owner note, or a note without a reason, is never the request", () => {
    const valid = comment("/merge 4f9c2e7", { at: "2026-12-20T11:00:00Z" });
    const note = comment("/merge miss flaky docs", { at: "2026-12-20T11:10:00Z", login: "owner" });
    const empty = comment("/merge unrelated", { at: "2026-12-20T11:20:00Z", login: "owner" });
    expect(selectRequest([note, empty, valid], WRITERS)).toBe(valid);
  });

  it("a malformed request by form is still the request (condition request answers it)", () => {
    const bare = comment("/merge", { at: "2026-12-20T11:10:00Z" });
    const valid = comment("/merge 4f9c2e7", { at: "2026-12-20T11:00:00Z" });
    expect(selectRequest([valid, bare], WRITERS)).toBe(bare);
  });

  it("an edited request is read as it stands and ordered by its creation time (MU-27)", () => {
    const edited = comment("/merge 4f9c2e7", {
      at: "2026-12-20T11:00:00Z",
      updated: "2026-12-20T11:50:00Z",
    });
    const newer = comment("/merge 0d1e3a5", { at: "2026-12-20T11:10:00Z" });
    expect(selectRequest([edited, newer], WRITERS)).toBe(newer);
  });

  it("two requests created in the same second: the higher id is newest", () => {
    const a = comment("/merge 4f9c2e7", { id: 5, at: "2026-12-20T11:00:00Z" });
    const b = comment("/merge 0d1e3a5", { id: 6, at: "2026-12-20T11:00:00Z" });
    expect(selectRequest([b, a], WRITERS)).toBe(b);
  });

  it("a request in a quote, a fence, or on line 2 is not a request (MU-28)", () => {
    for (const body of ["> /merge 4f9c2e7", "```\n/merge 4f9c2e7\n```", "ok\n/merge 4f9c2e7"]) {
      expect(selectRequest([comment(body)], WRITERS), body).toBeNull();
    }
  });

  it("does not modify the comment list", () => {
    const list = [
      comment("/merge 0d1e3a5", { at: "2026-12-20T11:10:00Z" }),
      comment("/merge 4f9c2e7"),
    ];
    const copy = structuredClone(list);
    selectRequest(list, WRITERS);
    expect(list).toEqual(copy);
  });
});

describe("owner notes (MU-26; §5.4, D-41, S-003 AC-12)", () => {
  it("returns the notes from writers, newest first, with their reasons", () => {
    const miss = comment("/merge miss flaky docs", { login: "owner", at: "2026-12-20T11:00:00Z" });
    const unrelated = comment("/merge unrelated runner outage", {
      login: "lead",
      at: "2026-12-20T11:05:00Z",
    });
    const noReason = comment("/merge miss", { login: "owner" });
    const fromReader = comment("/merge miss because", { login: "reader" });
    const fromBot = comment("/merge unrelated because", { login: "github-actions[bot]" });
    const request = comment("/merge 4f9c2e7");
    const notes = ownerNotes([miss, unrelated, noReason, fromReader, fromBot, request], WRITERS);
    expect(notes).toEqual([
      { comment: unrelated, kind: "unrelated", reason: "runner outage" },
      { comment: miss, kind: "miss", reason: "flaky docs" },
    ]);
  });
});

describe("loginsToCheck (what the snapshot layer reads permission for)", () => {
  it("lists each human author of a /merge or gate comment once, never an App", () => {
    const list = [
      comment("/merge 4f9c2e7", { login: "coordinator" }),
      comment("/merge miss x", { login: "owner" }),
      comment("/merge 4f9c2e7", { login: "coordinator" }),
      comment(
        "<!-- merge-gate:v1 request=1 door=none sha=" + HEAD + " outcome=error path=fallback -->",
        {
          login: "session",
        },
      ),
      comment(
        "<!-- merge-gate:v1 request=1 door=none sha=" + HEAD + " outcome=error path=fleet -->",
        {
          login: "dev-tasks-fleet[bot]",
        },
      ),
      comment("LGTM", { login: "reviewer" }),
    ];
    expect(loginsToCheck(list)).toEqual(["coordinator", "owner", "session"]);
  });

  it("reads the keyword without regard to case (D-68)", () => {
    expect(loginsToCheck([comment("/MERGE 4f9c2e7", { login: "lead" })])).toEqual(["lead"]);
  });
});
