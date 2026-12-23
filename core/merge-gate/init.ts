/**
 * `dev-tasks merge-gate init` (specification §8.9, D-38, D-46): write the
 * rules file with every door `off` when it is absent, and never overwrite it.
 * It makes no GitHub call; the setup steps it prints are the owner's to do.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DEFAULT_RULES, RULES_FILE_PATH, parseRules, serializeRules } from "./rules.js";

/** The remaining setup steps, in order (specification §8.9). */
export const MERGE_GATE_SETUP_STEPS: readonly string[] = Object.freeze([
  "Create the merge-hold issue and pin it. While it is missing, every door is held.",
  "Create the label `merge-hold`. The label on the open issue holds every gate merge; removing it releases the hold.",
  "Put the issue number in `merge_hold_issue`, and the fleet's and the reviewer's GitHub App slugs in `fleet_app` and `reviewer_app`.",
  "Add the fleet rules that run `dev-tasks merge-gate` for a `/merge` comment and for a failed default-branch run.",
  `Open a pull request with ${RULES_FILE_PATH}; the gate reads the file from the default branch only, and never passes a change to it.`,
]);

export type MergeGateInitResult =
  | { created: true; path: string }
  | {
      created: false;
      path: string;
      /** The existing file's first validation error, or `null` when it is valid. */
      problem: string | null;
    };

/** Write the rules file under `targetDir` unless it exists. */
export function initMergeGate(targetDir: string): MergeGateInitResult {
  const file = resolve(targetDir, RULES_FILE_PATH);
  if (existsSync(file)) return { created: false, path: RULES_FILE_PATH, problem: problemOf(file) };
  mkdirSync(dirname(file), { recursive: true });
  try {
    // `wx` refuses to replace a file created since the check above.
    writeFileSync(file, serializeRules(DEFAULT_RULES), { encoding: "utf-8", flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      return { created: false, path: RULES_FILE_PATH, problem: problemOf(file) };
    }
    throw err;
  }
  return { created: true, path: RULES_FILE_PATH };
}

function problemOf(file: string): string | null {
  let text: string;
  try {
    text = readFileSync(file, "utf-8");
  } catch (err) {
    return `cannot be read (${(err as Error).message})`;
  }
  const parsed = parseRules(text);
  return parsed.ok ? null : parsed.error;
}

/** The lines `init` prints on stdout. */
export function formatMergeGateInit(result: MergeGateInitResult): string {
  if (!result.created) return `${result.path} already exists; nothing changed.`;
  return [
    `Wrote ${result.path} with every door off.`,
    "",
    "Remaining setup:",
    ...MERGE_GATE_SETUP_STEPS.map((step, i) => `  ${i + 1}. ${step}`),
  ].join("\n");
}
