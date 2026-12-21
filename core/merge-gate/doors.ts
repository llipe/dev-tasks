/**
 * Door selection (specification §8.3, PRD FR-6, D-47, D-45, D-62). Pure.
 *
 * In order: a pull request with no changed files, 3,000 or more (the files
 * API stops at 3,000), or a number of distinct file names that differs from
 * `changed_files` (D-62) gets no door, naming the reason; any file the floor or `always_outside`
 * keeps out gives no door and is named; every file inside
 * `doors.documentation.include` gives the documentation door; anything else
 * is the standard door. One file outside a door sends the whole pull request
 * to the owner (PRD BR-3). A rename's old and new paths are both checked and
 * count once toward the limit.
 */
import { matchPattern } from "./patterns.js";
import { outsidePattern, type MergeGateRules } from "./rules.js";
import type { DoorName, Snapshot } from "./snapshot.js";

/** The files API returns at most this many files (D-47). */
export const FILES_LIMIT = 3000;

export type DoorSelection = { door: DoorName } | { door: "none"; detail: string };

/** Every path an entry touches: the new name, then the old one for a rename. */
function pathsOf(snapshot: Snapshot): string[] {
  return snapshot.files.flatMap((f) =>
    f.previous_filename !== undefined && f.previous_filename !== f.filename
      ? [f.filename, f.previous_filename]
      : [f.filename],
  );
}

export function selectDoor(rules: Readonly<MergeGateRules>, snapshot: Snapshot): DoorSelection {
  const changed = snapshot.pull_request.changed_files;
  // D-62: count distinct names, so a duplicated entry cannot stand in for a file the gate did not see.
  const distinct = new Set(snapshot.files.map((f) => f.filename)).size;
  if (changed === 0 && distinct === 0) {
    return { door: "none", detail: "the pull request has no changed files" };
  }
  if (changed >= FILES_LIMIT) {
    return {
      door: "none",
      detail: `${changed} changed files: ${FILES_LIMIT} or more cannot all be read`,
    };
  }
  // Fail closed: a file the gate did not see could be outside every door.
  if (distinct !== changed) {
    return {
      door: "none",
      detail: `the files list has ${distinct} distinct file names but changed_files is ${changed}`,
    };
  }
  const paths = pathsOf(snapshot);
  for (const path of paths) {
    const pattern = outsidePattern(rules, path);
    if (pattern !== null)
      return { door: "none", detail: `${path} is outside every door (${pattern})` };
  }
  const include = rules.doors.documentation.include;
  const inside = (path: string) =>
    include.some((pattern) => matchPattern(pattern, path, { ignoreCase: false }));
  return { door: paths.every(inside) ? "documentation" : "standard" };
}
