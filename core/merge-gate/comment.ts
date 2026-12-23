/**
 * The gate comment: its hidden marker, its visible body, how it is read back
 * and whom it is trusted from (specification §5.3, §8.6; D-27, D-37, D-51,
 * D-53, D-58). Pure.
 *
 * Line 1 is the marker
 * `<!-- merge-gate:v1 request=<id> door=<door> sha=<hex> outcome=<outcome> path=<path> -->`;
 * the body of §8.6 follows. Every text that comes from the pull request (a
 * file name in a detail, GitHub's message) is escaped onto one line, so a
 * hostile file name can neither add a second marker nor a table row nor a
 * live mention. The gate's own text (the hold condition's detail, with the
 * hold issue's `#N`) is put on one line but not escaped, so it stays a link.
 *
 * Reading back (D-53, D-67): any first line that starts `<!-- merge-gate:v<N>`
 * answers the request its `request=` names. Only a `v1` marker's fields are
 * read, in any order and with the sha in any case; any other version, or a
 * `v1` line missing, repeating or misspelling a field, is "answered, outcome
 * unknown". The gate always writes the canonical form. Trust (D-51): `path=fleet` only from
 * `<fleet_app>[bot]`, `path=fallback` only from an account with write
 * permission; a marker whose path cannot be read, from either.
 */
import { firstLine, hasWrite, newestFirst } from "./request.js";
import type {
  ConditionName,
  ConditionResult,
  DoorName,
  GateDecision,
  GatePath,
  IssueComment,
  Permissions,
} from "./snapshot.js";

/** The six outcomes a gate comment carries (§5.3). */
export const GATE_OUTCOMES = Object.freeze([
  "merged",
  "not-merged",
  "would-merge",
  "would-not-merge",
  "no-door",
  "error",
] as const);
export type GateCommentOutcome = (typeof GATE_OUTCOMES)[number];

export interface GateMarker {
  /** The request comment's id. */
  request: number;
  door: DoorName | "none";
  /** The head commit judged: 40 or 64 lower-case hexadecimal characters. */
  sha: string;
  outcome: GateCommentOutcome;
  path: GatePath;
}

export type ParsedGateComment =
  | { known: true; version: 1; marker: GateMarker }
  /** Answered, outcome unknown (D-53). `request` and `path` as far as they could be read. */
  | { known: false; version: number; request: number | null; path: GatePath | null };

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const DOORS: readonly string[] = ["documentation", "standard", "none"];
const PATHS: readonly string[] = ["fleet", "fallback"];

function checkMarker(m: GateMarker): GateMarker {
  const sha = m.sha.toLowerCase();
  if (!Number.isSafeInteger(m.request) || m.request <= 0) {
    throw new Error(`gate marker: request must be a positive comment id, not ${m.request}`);
  }
  if (!DOORS.includes(m.door)) throw new Error(`gate marker: unknown door ${m.door}`);
  if (!SHA.test(sha)) throw new Error(`gate marker: sha must be 40 or 64 hexadecimal characters`);
  if (!(GATE_OUTCOMES as readonly string[]).includes(m.outcome)) {
    throw new Error(`gate marker: unknown outcome ${m.outcome}`);
  }
  if (!PATHS.includes(m.path)) throw new Error(`gate marker: unknown path ${m.path}`);
  return { ...m, sha };
}

/** The marker line (§5.3). Throws on a field that would not parse back. */
export function renderMarker(marker: GateMarker): string {
  const m = checkMarker(marker);
  return `<!-- merge-gate:v1 request=${m.request} door=${m.door} sha=${m.sha} outcome=${m.outcome} path=${m.path} -->`;
}

const V1_LINE = /^<!-- merge-gate:v1([ \t]+[^ \t]+)*[ \t]+-->$/;
const V1_FIELDS: Readonly<Record<keyof GateMarker, RegExp>> = {
  request: /^[1-9][0-9]{0,15}$/,
  door: /^(?:documentation|standard|none)$/,
  sha: /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i,
  outcome: /^(?:merged|not-merged|would-merge|would-not-merge|no-door|error)$/,
  path: /^(?:fleet|fallback)$/,
};
const ANY_VERSION = /^<!-- merge-gate:v([0-9]+)(?=[ \t]|-->|$)/;
const LOOSE_REQUEST = /[ \t]request=([1-9][0-9]{0,15})(?=[ \t]|-->|$)/;
const LOOSE_PATH = /[ \t]path=(fleet|fallback)(?=[ \t]|-->|$)/;

/**
 * The five `v1` fields of a marker line, in any order and the sha in any
 * case (D-67); `null` when one is missing, repeated, unknown or not a valid
 * value, which makes the marker "answered, outcome unknown".
 */
function readV1(line: string): GateMarker | null {
  if (!V1_LINE.test(line)) return null;
  const tokens = line
    .slice("<!-- merge-gate:v1".length, -"-->".length)
    .split(/[ \t]+/)
    .filter((t) => t !== "");
  const fields = new Map<string, string>();
  for (const token of tokens) {
    const eq = token.indexOf("=");
    if (eq <= 0) return null;
    const key = token.slice(0, eq);
    if (!Object.hasOwn(V1_FIELDS, key) || fields.has(key)) return null;
    fields.set(key, token.slice(eq + 1));
  }
  for (const [key, pattern] of Object.entries(V1_FIELDS)) {
    const value = fields.get(key);
    if (value === undefined || !pattern.test(value)) return null;
  }
  const request = Number(fields.get("request"));
  if (!Number.isSafeInteger(request)) return null;
  return {
    request,
    door: fields.get("door") as GateMarker["door"],
    sha: fields.get("sha")!.toLowerCase(),
    outcome: fields.get("outcome") as GateCommentOutcome,
    path: fields.get("path") as GatePath,
  };
}

/** Read a comment's first line as a gate marker, or `null` when it is none. */
export function parseGateComment(body: string): ParsedGateComment | null {
  const line = firstLine(body);
  const version = ANY_VERSION.exec(line);
  if (version === null) return null;
  if (version[1] === "1") {
    const marker = readV1(line);
    if (marker !== null) return { known: true, version: 1, marker };
  }
  const request = LOOSE_REQUEST.exec(line);
  const requestId = request === null ? null : Number(request[1]);
  const path = LOOSE_PATH.exec(line);
  return {
    known: false,
    version: Number(version[1]),
    request: requestId !== null && Number.isSafeInteger(requestId) ? requestId : null,
    path: path === null ? null : (path[1] as GatePath),
  };
}

/**
 * The parsed marker when `comment` is a gate comment from an author trusted
 * for its path (D-51), otherwise `null`.
 */
export function trustedGateComment(
  comment: IssueComment,
  fleetApp: string | null,
  permissions: Permissions,
): ParsedGateComment | null {
  const parsed = parseGateComment(comment.body);
  if (parsed === null) return null;
  const login = comment.user.login;
  const fromFleet = fleetApp !== null && login === `${fleetApp}[bot]`;
  const fromWriter = hasWrite(login, permissions);
  const path = parsed.known ? parsed.marker.path : parsed.path;
  const trusted =
    path === "fleet" ? fromFleet : path === "fallback" ? fromWriter : fromFleet || fromWriter;
  return trusted ? parsed : null;
}

export interface GateAnswer {
  comment: IssueComment;
  parsed: ParsedGateComment;
}

/** The trusted answers to request `requestId`, newest first (§8.2 step 2). */
export function answersTo(
  requestId: number,
  comments: readonly IssueComment[],
  fleetApp: string | null,
  permissions: Permissions,
): GateAnswer[] {
  const answers: GateAnswer[] = [];
  for (const comment of [...comments].sort(newestFirst)) {
    const parsed = trustedGateComment(comment, fleetApp, permissions);
    if (parsed === null) continue;
    const answered = parsed.known ? parsed.marker.request : parsed.request;
    if (answered === requestId) answers.push({ comment, parsed });
  }
  return answers;
}

/** The score line's figures (§8.6, §8.7); computed by S-005. */
export interface ScoreLine {
  clean: number;
  /** `YYYY-MM-DD` (UTC) of the first counted merge, or `null` for a score of 0. */
  since: string | null;
  met: boolean;
}

/**
 * A score that could not be read (§8.7 step 4, D-75): the verdict stands and
 * the line reads `Score: unavailable (<reason>)`. It never counts toward the bar.
 */
export interface ScoreUnavailable {
  /** Why, as GitHub or `gh` said it; escaped onto one line when rendered. */
  unavailable: string;
}

/** What a shadow verdict's score line shows. */
export type ScoreShown = ScoreLine | ScoreUnavailable;

export interface GateCommentInput {
  marker: GateMarker;
  /** The condition named first, or `null`. */
  failed: ConditionName | null;
  /** One line: why. */
  detail: string;
  /** Every condition's result in order; empty for a rules refusal or an error. */
  conditions: readonly ConditionResult[];
  /** Required on the fallback path: `fleet silent <n> minutes` or `fleet error` (D-22). */
  fallback_reason: string | null;
  /** A standard door set to `on` evaluated as `shadow` (PRD AC-12). */
  forced_shadow: boolean;
  /** Shown on `would-merge` and `would-not-merge` only. */
  score: ScoreShown | null;
  /** The protection read returned 403 or 404 (D-27, D-58). */
  protection_notice: boolean;
  /** GitHub's message when the head branch could not be deleted after a merge (§8.5). */
  branch_delete_error: string | null;
}

const OUTCOME_WORDS: Record<GateCommentOutcome, string> = {
  merged: "merged",
  "not-merged": "not merged",
  "would-merge": "would merge",
  "would-not-merge": "would not merge",
  "no-door": "no door",
  error: "error",
};

/** Bidirectional formatting characters: removed, so no text can reorder what a reader sees. */
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const ZWSP = "\u200b";

/**
 * One line of untrusted text, safe inside Markdown and a table cell: line
 * breaks and other C0 and C1 control characters become spaces;
 * bidirectional controls are removed; HTML and Markdown characters are
 * escaped; and a zero-width space after every `@` and `#`, and inside `GH-`,
 * keeps GitHub from turning a name or a number into a mention or a
 * cross-reference (`@name`, `owner/repo#N`, `#N`, `GH-N`). An HTML entity
 * such as `&#64;` is not enough: GitHub decodes it before linking.
 */
export function escapeInline(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(BIDI, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\`*_[\]|])/g, "\\$1")
    .replace(/[@#]/g, `$&${ZWSP}`)
    .replace(/(G)(H-)/gi, `$1${ZWSP}$2`);
}

/**
 * The conditions whose detail is the gate's own text only: fixed words and
 * the hold issue's number from the rules file (`conditions.ts`, `hold`).
 * Their `#N` is not escaped, so it stays a link to the hold issue; the
 * text is still put on one line with its Markdown neutralised. Every other detail may quote a file name, a check
 * name, a branch or GitHub's message, and is escaped (S-004 review).
 */
const OWN_TEXT_CONDITIONS: ReadonlySet<ConditionName> = new Set(["hold"]);

/**
 * The gate's own text on one line. The structural escapes of `escapeInline`
 * still apply, since they change nothing a reader sees in the gate's real
 * text and keep a table row a row; only `#` is left alone, so the hold
 * issue's `#N` stays a link.
 */
function ownInline(text: string): string {
  return escapeInline(text).replace(new RegExp(`#${ZWSP}`, "g"), "#");
}

const detailText = (name: ConditionName | null, text: string) =>
  name !== null && OWN_TEXT_CONDITIONS.has(name) ? ownInline(text) : escapeInline(text);

export const PROTECTION_NOTICE =
  "Note: no server-side protection found, or not readable with this credential.";
export const FORCED_SHADOW_NOTICE =
  "The standard door is set to on and is evaluated as shadow in release 1.";

/** The whole comment: the marker on line 1, then the body of §8.6. */
export function renderGateComment(input: GateCommentInput): string {
  const m = checkMarker(input.marker);
  if (m.path === "fallback" && (input.fallback_reason ?? "").trim() === "") {
    throw new Error("gate comment: a fallback comment needs its fallback reason");
  }
  const words = OUTCOME_WORDS[m.outcome] + (input.failed === null ? "" : `: ${input.failed}`);
  const door = m.door === "none" ? "no door" : `${m.door} door`;
  const path =
    m.path === "fleet" ? "fleet" : `local fallback: ${escapeInline(input.fallback_reason ?? "")}`;
  const lines = [
    renderMarker(m),
    `**Merge gate: ${words}** · ${door} · \`${m.sha.slice(0, 7)}\` · ${path}`,
    "",
    // The headline detail is `<failed>: <that condition's detail>` (decide.ts).
    detailText(input.failed, input.detail),
  ];
  if (input.forced_shadow) lines.push("", FORCED_SHADOW_NOTICE);
  if (input.conditions.length > 0) {
    lines.push("", "| Condition | Result |", "| --------- | ------ |");
    for (const c of input.conditions) {
      lines.push(
        `| ${c.name} | ${c.pass ? "pass" : "**fail**"}: ${detailText(c.name, c.detail)} |`,
      );
    }
  }
  const shadow = m.outcome === "would-merge" || m.outcome === "would-not-merge";
  const notes: string[] = [];
  if (shadow && input.score !== null) notes.push(scoreLine(m.door, input.score));
  if (input.protection_notice) notes.push(PROTECTION_NOTICE);
  if (input.branch_delete_error !== null) {
    notes.push(`Note: the head branch was not deleted: ${escapeInline(input.branch_delete_error)}`);
  }
  if (notes.length > 0) lines.push("", ...notes);
  return lines.join("\n") + "\n";
}

function scoreLine(door: GateMarker["door"], score: ScoreShown): string {
  if ("unavailable" in score) return `Score: unavailable (${escapeInline(score.unavailable)})`;
  const counted =
    score.clean === 0 || score.since === null
      ? `${score.clean} clean`
      : `${score.clean} clean since ${escapeInline(score.since)}`;
  return `Score, ${door} door: ${counted}. Bar: 30 clean over 14 days. ${score.met ? "met" : "not met"}.`;
}

/** What the snapshot layer adds after acting on a decision (S-004). */
export interface GateCommentExtras {
  protection_notice: boolean;
  score?: ScoreShown | null;
  branch_delete_error?: string | null;
  /**
   * Only for `merge` reported as `not-merged` (§8.5): `state`, with
   * GitHub's message in `detail`. Any other decision keeps its own condition
   * and detail, and giving either here is refused.
   */
  failed?: ConditionName | null;
  detail?: string;
}

/**
 * The comment for a decision that posts one, under the outcome the snapshot
 * layer reports: the decision's own, or for `merge` either `merged` or
 * `not-merged` after the merge call (§8.5). A rejected merge must name
 * `state` and GitHub's message; nothing else may override the decision's
 * condition or detail. Throws for a decision that posts no comment
 * (`nothing`, `wait`) or an outcome it cannot carry.
 */
export function gateCommentFor(
  decision: GateDecision,
  outcome: GateCommentOutcome,
  extras: GateCommentExtras,
): GateCommentInput {
  const d = decision;
  if (d.outcome === "nothing" || d.outcome === "wait" || d.request === null || d.door === null) {
    throw new Error(`gate comment: a ${d.outcome} decision posts no comment`);
  }
  const allowed = d.outcome === "merge" ? ["merged", "not-merged"] : [d.outcome];
  if (!allowed.includes(outcome)) {
    throw new Error(`gate comment: a ${d.outcome} decision cannot be reported as ${outcome}`);
  }
  const rejected = d.outcome === "merge" && outcome === "not-merged";
  if (rejected) {
    if (extras.failed !== "state" || (extras.detail ?? "").trim() === "") {
      throw new Error(
        "gate comment: a rejected merge is reported as not-merged: state with GitHub's message",
      );
    }
  } else if (extras.failed !== undefined || extras.detail !== undefined) {
    throw new Error(
      `gate comment: extras cannot override the condition or detail of a ${outcome} answer`,
    );
  }
  return {
    marker: { request: d.request.id, door: d.door, sha: d.sha, outcome, path: d.path },
    failed: rejected ? "state" : d.failed,
    detail: rejected ? extras.detail! : d.detail,
    conditions: d.conditions,
    fallback_reason: d.fallback_reason,
    forced_shadow: d.forced_shadow,
    score: extras.score ?? null,
    protection_notice: extras.protection_notice,
    branch_delete_error: extras.branch_delete_error ?? null,
  };
}

/**
 * Whether `comment` is a fleet rules refusal for request `requestId` from
 * any App account (D-65): a `[bot]` author, a `v1` marker with
 * `door=none outcome=not-merged path=fleet`, and the headline naming
 * `rules`. Used only so the fleet does not repeat its refusal when the
 * rules file, and so `fleet_app`, cannot be read; a forged one can only
 * suppress a duplicate refusal, never cause a merge.
 */
export function isFleetRulesRefusal(comment: IssueComment, requestId: number): boolean {
  if (!comment.user.login.endsWith("[bot]")) return false;
  const parsed = parseGateComment(comment.body);
  if (parsed === null || !parsed.known) return false;
  const m = parsed.marker;
  if (m.request !== requestId || m.door !== "none" || m.outcome !== "not-merged") return false;
  if (m.path !== "fleet") return false;
  const headline = comment.body.split(/\r?\n/)[1] ?? "";
  return headline.startsWith("**Merge gate: not merged: rules**");
}
