/**
 * The rules-file pattern matcher (specification §5.1, D-45, D-46).
 *
 * Patterns are repository-relative and `/`-separated. `*` matches within one
 * path segment (the empty string included), a segment that is exactly `**`
 * matches zero or more whole segments, and every other character is literal.
 * Matching that keeps a file out of a door ignores case; matching that lets a
 * file in respects it, so the caller chooses with `ignoreCase`.
 *
 * No dependency (`SIMPLICITY.md`): a glob library would bring brackets,
 * braces and `?`, which this contract reads as literal characters.
 */

/** Why a pattern is invalid, or `null` when it is valid (D-46, D-63). */
export function invalidPatternReason(pattern: string): string | null {
  if (pattern === "") return "is empty";
  if (pattern.startsWith("/")) return "starts with /";
  if (pattern.endsWith("/")) return "ends with /";
  if (pattern.includes("\\")) return "contains a backslash";
  for (const segment of pattern.split("/")) {
    // An empty segment (`docs//x`) matches no path, so a typo would silently exclude nothing (D-63).
    if (segment === "") return "has an empty segment";
    if (segment === "." || segment === "..") return `has a ${segment} segment`;
  }
  return null;
}

/** Whether `path` matches `pattern`. Both are `/`-separated. */
export function matchPattern(
  pattern: string,
  path: string,
  options: { ignoreCase: boolean },
): boolean {
  const fold = (s: string) => (options.ignoreCase ? s.toLowerCase() : s);
  // Consecutive `**` segments mean the same as one; collapsing them keeps the search linear in practice.
  const p = fold(pattern)
    .split("/")
    .filter((seg, i, all) => !(seg === "**" && all[i - 1] === "**"));
  return matchSegments(p, 0, fold(path).split("/"), 0);
}

function matchSegments(p: string[], pi: number, s: string[], si: number): boolean {
  if (pi === p.length) return si === s.length;
  if (p[pi] === "**") {
    for (let k = si; k <= s.length; k++) {
      if (matchSegments(p, pi + 1, s, k)) return true;
    }
    return false;
  }
  return si < s.length && matchSegment(p[pi], s[si]) && matchSegments(p, pi + 1, s, si + 1);
}

/** One segment: `*` matches any run of characters, everything else is literal. */
function matchSegment(pattern: string, segment: string): boolean {
  const parts = pattern.split("*");
  if (parts.length === 1) return pattern === segment;
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (segment.length < first.length + last.length) return false;
  if (!segment.startsWith(first) || !segment.endsWith(last)) return false;
  // The middle parts appear in order between the prefix and the suffix; leftmost is always safe.
  let at = first.length;
  const end = segment.length - last.length;
  for (const part of parts.slice(1, -1)) {
    const found = segment.indexOf(part, at);
    if (found === -1 || found + part.length > end) return false;
    at = found + part.length;
  }
  return true;
}
