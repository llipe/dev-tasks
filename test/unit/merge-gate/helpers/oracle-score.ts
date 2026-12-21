/**
 * Reference oracle for the shadow score (specification §8.7, D-52), written
 * in the test and never imported from production (test plan, "Reference
 * oracles"). It works on an already-classified history: one entry per
 * pull request and commit, each clean (with its merge time), a miss (with
 * the time it became known) or pending. `score.test.ts` builds comments and
 * pull-request answers from the same history and checks that the production
 * score equals this one.
 */
export type OracleFate =
  | { kind: "clean"; mergedAt: number }
  | { kind: "miss"; knownAt: number }
  | { kind: "pending" };

export interface OracleScore {
  clean: number;
  /** `YYYY-MM-DD` of the first counted merge, UTC; `null` for 0. */
  since: string | null;
  met: boolean;
}

const BAR_COUNT = 30;
const BAR_MS = 14 * 24 * 60 * 60 * 1000;

export function oracleScore(history: readonly OracleFate[], now: number): OracleScore {
  let newestMiss = -Infinity;
  for (const h of history) if (h.kind === "miss" && h.knownAt > newestMiss) newestMiss = h.knownAt;
  const counted: number[] = [];
  for (const h of history)
    if (h.kind === "clean" && h.mergedAt > newestMiss) counted.push(h.mergedAt);
  if (counted.length === 0) return { clean: 0, since: null, met: false };
  const first = Math.min(...counted);
  return {
    clean: counted.length,
    since: new Date(first).toISOString().slice(0, 10),
    met: counted.length >= BAR_COUNT && now - first >= BAR_MS,
  };
}
