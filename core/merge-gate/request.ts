/**
 * The request and the owner notes (specification §5.2, §5.4, §8.2 step 1;
 * D-18, D-41, D-44, D-51, D-58). Pure.
 *
 * A request is a comment whose first line starts with `/merge`, in any letter
 * case (D-68), followed by a space, a tab or the end of the line, and is not
 * an owner note, from an
 * account with write permission. The newest such comment, by creation time,
 * is the request; whether it is well formed and names the head commit is
 * condition `request`, so a malformed one is still the request and is
 * answered. An owner note is `/merge miss <reason>` or
 * `/merge unrelated <reason>` on the first line; one without a reason is
 * ignored and is never a request.
 *
 * Write permission comes from the collaborator permission endpoint, read by
 * the snapshot layer into `Permissions` (D-51). An App account, whose login
 * ends in `[bot]`, is never a writer: `github-actions[bot]` cannot ask, note
 * or answer for the fallback.
 */
import type { IssueComment, Permissions } from "./snapshot.js";

/** The form a request must take (§5.2). */
export const REQUEST_FORM = "/merge <sha>";

/** The permissions that count as write access (D-51). */
export const WRITE_PERMISSIONS: readonly string[] = Object.freeze(["admin", "maintain", "write"]);

/** Whether `login` has write permission. Never true for an App account. */
export function hasWrite(login: string, permissions: Permissions): boolean {
  if (login.endsWith("[bot]")) return false;
  if (!Object.hasOwn(permissions, login)) return false;
  const permission = permissions[login];
  return typeof permission === "string" && WRITE_PERMISSIONS.includes(permission);
}

/** The first line of a comment body, without its line ending. */
export function firstLine(body: string): string {
  const end = body.search(/\r?\n/);
  return end === -1 ? body : body.slice(0, end);
}

// `i` (D-68): the keyword and the note words in any letter case. Without the `u`
// flag only ASCII letters fold, so no look-alike (`\u017f`, `\u212a`) matches.
const MERGE_COMMAND = /^\/merge(?:[ \t]|$)/i;
// `s`: a stray `\r` or `\u2028` inside the reason must not turn a note into a request.
const OWNER_NOTE = /^\/merge[ \t]+(miss|unrelated)(?:[ \t]+(.*))?$/is;

export type OwnerNoteKind = "miss" | "unrelated";

export type MergeComment =
  | { kind: "request" }
  | { kind: "note"; note: OwnerNoteKind; reason: string }
  /** An owner note without a reason (§5.4): neither a note nor a request. */
  | { kind: "ignored"; note: OwnerNoteKind };

/** What a comment is by its first line alone, or `null` when it is no `/merge` comment. */
export function classifyMergeComment(body: string): MergeComment | null {
  const line = firstLine(body);
  if (!MERGE_COMMAND.test(line)) return null;
  const note = OWNER_NOTE.exec(line);
  if (note !== null) {
    const kind = note[1].toLowerCase() as OwnerNoteKind;
    const reason = (note[2] ?? "").trim();
    return reason === "" ? { kind: "ignored", note: kind } : { kind: "note", note: kind, reason };
  }
  return { kind: "request" };
}

const WELL_FORMED = /^\/merge[ \t]+([0-9a-f]{7,64})$/i;

/**
 * The commit a request names: `/merge <sha>` and nothing else, the sha 7 to
 * 64 hexadecimal characters, returned in lower case (§5.2, D-44, D-58).
 * Surrounding whitespace, a trailing line ending included, is ignored.
 * `bare` is a `/merge` with no argument, answered with the form to use.
 */
export function requestedSha(
  body: string,
): { ok: true; sha: string } | { ok: false; bare: boolean } {
  const text = body.trim();
  const form = WELL_FORMED.exec(text);
  if (form === null) return { ok: false, bare: /^\/merge$/i.test(text) };
  return { ok: true, sha: form[1].toLowerCase() };
}

/** Newest first: by creation time, then by id for comments created in the same second. */
export function newestFirst(a: IssueComment, b: IssueComment): number {
  const byTime = Date.parse(b.created_at) - Date.parse(a.created_at);
  return byTime !== 0 && !Number.isNaN(byTime) ? byTime : b.id - a.id;
}

/** The request (§8.2 step 1): the newest request by form from a writer, or `null`. */
export function selectRequest(
  comments: readonly IssueComment[],
  permissions: Permissions,
): IssueComment | null {
  const requests = comments.filter(
    (c) => classifyMergeComment(c.body)?.kind === "request" && hasWrite(c.user.login, permissions),
  );
  return [...requests].sort(newestFirst)[0] ?? null;
}

export interface OwnerNote {
  comment: IssueComment;
  kind: OwnerNoteKind;
  reason: string;
}

/** The owner notes from writers, newest first (§5.4, D-41); the score reads them (S-005). */
export function ownerNotes(
  comments: readonly IssueComment[],
  permissions: Permissions,
): OwnerNote[] {
  const notes: OwnerNote[] = [];
  for (const comment of [...comments].sort(newestFirst)) {
    const parsed = classifyMergeComment(comment.body);
    if (parsed?.kind === "note" && hasWrite(comment.user.login, permissions)) {
      notes.push({ comment, kind: parsed.note, reason: parsed.reason });
    }
  }
  return notes;
}

const GATE_MARKER_START = /^<!-- merge-gate:v\d/;

/**
 * The logins whose permission the snapshot layer must read, in first-seen
 * order: each human author of a `/merge` comment or a gate comment. An App
 * account is never a writer, so it is not listed.
 */
export function loginsToCheck(comments: readonly IssueComment[]): string[] {
  const logins = new Set<string>();
  for (const c of comments) {
    const line = firstLine(c.body);
    if (c.user.login.endsWith("[bot]")) continue;
    if (MERGE_COMMAND.test(line) || GATE_MARKER_START.test(line)) logins.add(c.user.login);
  }
  return [...logins];
}
