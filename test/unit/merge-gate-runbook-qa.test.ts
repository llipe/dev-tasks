/**
 * S-009 (#380) completion-gate QA: `docs/runbooks/runbook-operate-merge-gate.md`
 * against the code it documents. Each sample the runbook prints (the `init`
 * output, the rules fragments, the marker line, the score lines, the JSON
 * line, the outcomes and the exit codes) is compared with what the code
 * produces, and each limit S-009's acceptance criteria name is pinned to the
 * decision it states (D-16, D-71, D-72, D-74, D-78, #369, #383, #384, D-52).
 * Expected values come from the code's exported constants and renderers, so a
 * changed CLI fails here until the runbook follows.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ExitCode } from "#core/exit-codes.js";
import { GATE_OUTCOMES, renderGateComment, renderMarker } from "#core/merge-gate/comment.js";
import { unexpectedErrorLine } from "#core/merge-gate/evaluate.js";
import { formatMergeGateInit } from "#core/merge-gate/init.js";
import { invalidPatternReason } from "#core/merge-gate/patterns.js";
import { DEFAULT_RULES, FLOOR, RULES_FILE_PATH, parseRules } from "#core/merge-gate/rules.js";
import { BAR_CLEAN, BAR_MS, SCORE_WINDOW_DAYS } from "#core/merge-gate/score.js";
import { decidePreDoor } from "#core/merge-gate/decide.js";
import { CONDITION_ORDER } from "#core/merge-gate/snapshot.js";

const RUNBOOK = readFileSync("docs/runbooks/runbook-operate-merge-gate.md", "utf8");
const PACKAGE = JSON.parse(readFileSync("package.json", "utf8")) as { name: string };

const section = (start: string, end: string): string =>
  RUNBOOK.split(start)[1]?.split(end)[0] ?? "";

/** The fenced blocks of one info string, in order. */
const fences = (text: string, lang: string): string[] =>
  [...text.matchAll(new RegExp("```" + lang + "\\n([\\s\\S]*?)\\n```", "g"))].map((m) => m[1]);

const limits = (): string => section("### Limits", "## Steps");
const HEAD = "4f9c2e7a1b3d5f6081a2c4e6f8b0d1e3a5c7e9f1";

/** A rules file built from the defaults plus the runbook's JSON fragments. */
/** A mutable copy of the default rules, for the refusal cases. */
interface RulesCopy {
  doors: { documentation: { mode: string }; standard: { mode: string } };
  fleet_app: string | null;
}
const rulesCopy = (): RulesCopy => JSON.parse(JSON.stringify(DEFAULT_RULES)) as RulesCopy;

function rulesWith(...fragments: string[]): string {
  const rules = JSON.parse(JSON.stringify(DEFAULT_RULES)) as Record<string, unknown>;
  for (const f of fragments) Object.assign(rules, JSON.parse(`{${f}}`));
  return JSON.stringify(rules);
}

describe("runbook-operate-merge-gate against the CLI (S-009 QA)", () => {
  it("RB-1: § 1 and § 5 print exactly what `init` prints", () => {
    const step1 = section("### 1. Write the rules file", "### 2.");
    expect(fences(step1, "text")[0]).toBe(
      formatMergeGateInit({ created: true, path: RULES_FILE_PATH }),
    );
    const exists = formatMergeGateInit({ created: false, path: RULES_FILE_PATH, problem: null });
    expect(step1).toContain(`\`${exists}\``);
    expect(section("### 5. Open the pull request", "### 6.")).toContain(`\`${exists}\``);
    expect(RUNBOOK).toContain("`merge-gate init: the existing file is invalid:`");
  });

  it("RB-2: the § 2, § 4 and § 7 JSON fragments parse into a valid rules file", () => {
    const [outside] = fences(section("### 2. Add your own", "### 3."), "json");
    const [fields] = fences(section("### 4. Set `merge_hold_issue`", "### 5."), "json");
    const [doors] = fences(section("### 7. Set a door to `shadow`", "### 8."), "json");
    const filled = (f: string) =>
      f.replace("<fleet app slug>", "dev-tasks-fleet").replace("<reviewer app slug>", "reviewer");
    const parsed = parseRules(rulesWith(outside, filled(fields), doors));
    expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rules.doors.documentation.mode).toBe("shadow");
    expect(parsed.rules.doors.standard.mode).toBe("shadow");
    // The § 2 example keeps every default pattern and adds the consumer's own (D-64).
    for (const p of DEFAULT_RULES.always_outside) expect(parsed.rules.always_outside).toContain(p);
  });

  it("RB-3: § 2's pattern rules and floor match the matcher and FLOOR", () => {
    const step2 = section("### 2. Add your own", "### 3.");
    for (const [pattern, words] of [
      ["", "empty"],
      ["/docs", "starts or ends with `/`"],
      ["docs/", "starts or ends with `/`"],
      ["docs\\x", "backslash"],
      ["docs//x", "empty, `.` or `..` segment"],
      ["docs/./x", "empty, `.` or `..` segment"],
      ["docs/../x", "empty, `.` or `..` segment"],
    ] as const) {
      expect(invalidPatternReason(pattern), pattern).not.toBeNull();
      expect(step2).toContain(words);
    }
    const floorNames = FLOOR.map((p) => p.replace(/^\*\*\//, "").replace(/\/\*\*$/, ""));
    for (const name of floorNames) expect(step2).toContain(`\`${name}\``);
    expect(step2).toContain("always outside, at any\ndepth");
  });

  it("RB-4: § 8's marker template has the five fields renderMarker writes, in order", () => {
    const [template] = fences(section("### 8. Read verdicts", "| Outcome"), "text");
    const first = template.split("\n")[0];
    const real = renderMarker({
      request: 9001,
      door: "documentation",
      sha: HEAD,
      outcome: "would-merge",
      path: "fallback",
    });
    const keys = (line: string) => [...line.matchAll(/ (\w+)=/g)].map((m) => m[1]);
    expect(keys(first)).toEqual(keys(real));
    expect(first.startsWith("<!-- merge-gate:v1 ")).toBe(true);
    expect(real.startsWith("<!-- merge-gate:v1 ")).toBe(true);
  });

  it("RB-5: § 8's outcomes table lists exactly the six comment outcomes", () => {
    const table = section("| Outcome           | Meaning", "A door set to `off`");
    const listed = [...table.matchAll(/^\| `([a-z-]+)`/gm)].map((m) => m[1]);
    expect([...listed].sort()).toEqual([...GATE_OUTCOMES].sort());
  });

  it("RB-6: § 8's score lines are the lines a shadow verdict renders", () => {
    const step8 = section("### 8. Read verdicts", "### 9.");
    const render = (clean: number, since: string | null) =>
      renderGateComment({
        marker: {
          request: 1,
          door: "documentation",
          sha: HEAD,
          outcome: "would-merge",
          path: "fleet",
        },
        failed: null,
        detail: "every condition holds",
        conditions: [],
        fallback_reason: null,
        forced_shadow: false,
        score: { clean, since, met: false },
        protection_notice: false,
        branch_delete_error: null,
      })
        .trimEnd()
        .split("\n")
        .at(-1)!;
    const [first, later] = fences(step8, "text").slice(1);
    expect(first).toBe(render(0, null));
    expect(later).toBe(render(12, "2027-01-04"));
    expect(step8).toContain(
      `The bar is met at ${BAR_CLEAN} clean, the first at least 14 days old.`,
    );
    expect(BAR_MS).toBe(14 * 24 * 60 * 60 * 1000);
    expect(step8).toContain("`Score: unavailable (<reason>)`");
  });

  it("RB-7: § 12's JSON line has the keys, in order, of the line `evaluate` prints", () => {
    const [sample] = fences(section("### 12. Run the local fallback", "### 13."), "text");
    const line = JSON.parse(sample) as Record<string, unknown>;
    expect(Object.keys(line)).toEqual(Object.keys(unexpectedErrorLine("0.0.0", new Error("x"))));
    expect(line.marker).toBe("merge-gate:v1");
    expect(line.path).toBe("fallback");
  });

  it("RB-8: § 12's exit codes are ExitCode's", () => {
    const step12 = section("### 12. Run the local fallback", "### 13.");
    expect(step12).toContain(`\`${ExitCode.Success}\` answered or nothing to do`);
    expect(step12).toContain(`\`${ExitCode.GeneralError}\` an error of its own`);
    expect(step12).toContain(`\`${ExitCode.InvalidUsage}\` invalid usage`);
    expect(step12).toContain(`\`${ExitCode.DependencyError}\` \`gh\` is`);
  });

  it("RB-9: § 12's silence default is the default `fleet_silence_minutes`", () => {
    expect(section("### 12. Run the local fallback", "### 13.")).toContain(
      `(${DEFAULT_RULES.fleet_silence_minutes} by default)`,
    );
  });

  it("RB-10: § 6's fleet rules run the published package", () => {
    const step6 = section("### 6. Add the fleet rules", "### 7.");
    expect(step6).toContain(`npx ${PACKAGE.name}@<pinned version> merge-gate evaluate <pr>`);
    expect(step6).toContain(
      `npx ${PACKAGE.name}@<pinned version> merge-gate after-run <head sha> --run-url <workflow_run.html_url>`,
    );
  });

  it("RB-11: every S-009 limit is in § Limits with its decision", () => {
    const l = limits();
    // Specification §7: requests and fallback runs need a user token.
    expect(l).toContain("**Requests and fallback runs need a user token.**");
    expect(l).toContain("An App account\n  (`[bot]`) never counts as having write permission");
    // D-71.
    expect(l).toContain("**Never run `evaluate` with a workflow's `GITHUB_TOKEN`.**");
    expect(l).toMatch(/`github-actions\[bot\]`, an account the gate never trusts[\s\S]*\(D-71\)/);
    // D-72.
    expect(l).toMatch(/full GitHub\s+issue URL can still link the gate comment[\s\S]*\(D-72\)/);
    // D-74.
    expect(l).toMatch(
      /up to three times[\s\S]*exits `1`[\s\S]*still says `merged`[\s\S]*no gate\s+comment to the owner \(D-74\)/,
    );
    // D-78.
    expect(l).toMatch(
      /`workflow_run\.html_url`[\s\S]*`#fragment` is stripped[\s\S]*exits `2`[\s\S]*\(D-78\)/,
    );
    // D-16: single identity.
    expect(l).toMatch(/\*\*Single identity\.\*\*[\s\S]*\(D-16\)/);
    // #369: Kiro and Copilot.
    expect(l).toMatch(/Kiro hook does not block the raw API merge yet \(#369\)/);
    expect(l).toContain("Copilot has no hooks");
    // #383, #384: the guard's other limits.
    expect(l).toMatch(/Other API writes to the default branch are not blocked\s+\(#383\)/);
    expect(l).toMatch(/reads the last `-m` of a commit, not the\s+first\s+\(#384\)/);
    // No server-side protection required.
    expect(l).toContain("**No server-side protection is required.**");
    // D-52: the score window.
    expect(l).toContain(`**The score looks back ${SCORE_WINDOW_DAYS} days.**`);
    expect(l).toContain(`created in the last ${SCORE_WINDOW_DAYS} days (UTC)`);
  });

  it("RB-12: 'Before any door is on' lists path detection (4.23) and the App-token merge, with a place to record each", () => {
    const before = section("### Before any door is on", "### 10.");
    expect(before).toContain("1. **Path detection.**");
    expect(before).toContain("2. **An App-token merge starts the consumer's workflows**");
    expect(before).toContain("check 4.23 of the plan");
    const rows = [...before.matchAll(/^\| (\d)\. [^|]+\|\s+\|\s+\|\s+\|\s+\|$/gm)].map((m) => m[1]);
    expect(rows).toEqual(["1", "1", "2", "3", "4", "5"]);
  });

  it("RB-13: § 13 restates the lanes rules D-88 to D-91 in the lanes wording", () => {
    const step13 = section("### 13. Parallel-lanes repositories", "## Verification");
    expect(step13).toContain(
      "exists on `main`, unless it parses and every door in it is `off`, so an\ninvalid file is still asked",
    );
    expect(step13).toMatch(
      /neither posts `\/merge` nor runs the fallback while the `production-infra`\s+lock is held or `main` is red/,
    );
    expect(step13).toContain("(D-88)");
    expect(step13).toMatch(/does not ask about danny's own\s+pull requests \(D-90\)/);
    expect(step13).toMatch(/only for\s+a pull request danny asked about \(D-91\)/);
  });
});

// S-009 review fixes: D-92, D-93, the audit findings S9-2 to S9-9 and the QA
// mismatches 1 to 4. Written before the runbook text they pin.
describe("runbook-operate-merge-gate review fixes (S-009, D-92, D-93)", () => {
  const step = (n: number, next: string) => section(`### ${n}. `, next);
  const flat = (t: string) => t.replace(/\s+/g, " ");

  it("D-92: § 6 has workflow_run received on a fleet endpoint of its own, bot guard off, and says why", () => {
    const step6 = flat(step(6, "### 7."));
    expect(step6).toContain("**Receive `workflow_run` on a fleet endpoint of its own** (D-92)");
    expect(step6).toContain("only `workflow_run` in its event allowlist");
    expect(step6).toContain('"Ignore events from the fleet\'s bot" off');
    // Why: the run is sent as the fleet's bot, so the default guard drops it.
    expect(step6).toMatch(
      /sent as the fleet's bot[^.]*\. [^.]*guard drops it[^.]*`after-run` never sets the merge hold/,
    );
    // Why it is safe: after-run only labels and comments.
    expect(step6).toMatch(
      /`after-run` only adds a label, reopens the hold issue if it\s+was closed, and posts a comment[^.]*nothing loops/,
    );
    expect(step6).toMatch(/its own GitHub webhook registration, sending only\s+"Workflow runs"/);
    expect(step6).toMatch(
      /llipe\/dev-tasks-agent-fleet#578\)?,? the separate endpoint is no longer needed/,
    );
  });

  it("D-92: 'Before any door is on' has check 5, a red run after a gate merge sets the hold, with a row", () => {
    const before = section("### Before any door is on", "### 10.");
    expect(before).toContain("5. **A red run after a gate merge sets the hold** (D-92).");
    expect(flat(before)).toMatch(
      /the `merge-hold` label appears on the hold issue and the hold comment[^.]*is posted/,
    );
    expect(before).toContain("`<!-- merge-gate-hold:v1`");
    expect(before).toMatch(/^\| 5\. Red run after a gate merge sets hold\s+\|/m);
  });

  it("D-94: § 6's workflow_run rule calls after-run for failure, timed_out and startup_failure, not cancelled", () => {
    const step6 = flat(step(6, "### 7."));
    const rule = step6.match(/- `workflow_run` completed with conclusion (.*?) on the default/);
    expect(rule?.[1]).toBe("`failure`, `timed_out` or `startup_failure`");
    expect(rule?.[1]).not.toMatch(/cancelled/);
    expect(step6).toMatch(/`cancelled` run is left out[^.]*superseding it \(D-94\)/);
  });

  it("S9-6: § 6 names the fleet's two pages and says the fleet has no workflow_run rule yet", () => {
    const step6 = flat(step(6, "### 7."));
    expect(step6).not.toContain("which routes `/review` the same way");
    expect(step6).toContain("`docs/runbooks/webhook-rules.md`");
    expect(step6).toContain("`docs/runbooks/code-review-deployment.md` § 4");
    expect(step6).toMatch(/has no `workflow_run` rule yet \(llipe\/dev-tasks-agent-fleet#578\)/);
  });

  it("D-93: § Limits says the gate does not read lanes locks and who sets the hold", () => {
    const l = flat(limits());
    expect(l).toContain("**The gate does not read lanes locks** (D-93).");
    expect(l).toContain(
      "a `/merge` posted before the `production-infra` lock was taken is not held by that lock and can still be answered, and merged, during the lock",
    );
    expect(l).toMatch(/For a production window, the owner sets the merge hold/);
    expect(l).toMatch(
      /danny reports a red `main` after a gate merge with no hold to the owner and does not set the hold/,
    );
  });

  it("QA mismatch 1: Verification gives the score line to would-merge and would-not-merge only", () => {
    const v = flat(section("## Verification", "## Rollback"));
    expect(v).not.toContain(
      "`would-merge`, `would-not-merge` or `no-door`, ending with the score line",
    );
    expect(v).toContain("A `would-merge` or `would-not-merge` comment ends with the score line");
    expect(v).toContain("a `no-door` comment has no score line");
    // The renderer agrees: a no-door comment carries no score line even when given one.
    const noDoor = renderGateComment({
      marker: { request: 1, door: "none", sha: HEAD, outcome: "no-door", path: "fleet" },
      failed: "files",
      detail: "docs/x.ts is outside every door",
      conditions: [],
      fallback_reason: null,
      forced_shadow: false,
      score: { clean: 3, since: "2027-01-04", met: false },
      protection_notice: false,
      branch_delete_error: null,
    });
    expect(noDoor).not.toContain("Score");
  });

  it("QA mismatch 2: a rules refusal is not-merged with door none, whatever the door modes", () => {
    const table = flat(section("| Outcome           | Meaning", "A door set to `off`"));
    expect(table).toContain(
      "A `rules` refusal is `not-merged` with door `none`, whatever the door modes.",
    );
    for (const mode of ["off", "shadow", "on"] as const) {
      const rules = rulesCopy();
      rules.doors.documentation.mode = mode;
      rules.doors.standard.mode = mode;
      rules.fleet_app = null;
      const pre = decidePreDoor({
        rules_text: JSON.stringify(rules),
        path: "fleet",
        comments: [
          {
            id: 1,
            user: { login: "owner" },
            body: `/merge ${HEAD}`,
            created_at: "2027-01-01T00:00:00Z",
          },
        ],
        permissions: { owner: "write" },
        sha: HEAD,
        now: new Date("2027-01-01T00:01:00Z"),
      });
      expect(pre.kind, mode).toBe("stop");
      if (pre.kind !== "stop") continue;
      expect(pre.decision.outcome, mode).toBe("not-merged");
      expect(pre.decision.door, mode).toBe("none");
      expect(pre.decision.failed, mode).toBe("rules");
    }
  });

  it("QA mismatch 3 and S9-9: fleet_app null on the fallback exits 0 with nothing, condition rules, posting nothing", () => {
    const step4 = flat(step(4, "### 5."));
    expect(step4).toContain(
      "the fallback refuses too: it exits `0` with outcome `nothing` and condition `rules`, and posts nothing",
    );
    const nothingRow = RUNBOOK.split("\n").find((l) => l.startsWith("| `nothing` |")) ?? "";
    expect(nothingRow).toContain("no request from an account with write permission");
    expect(nothingRow).toContain("a `rules` refusal (condition `rules`)");
    const rules = rulesCopy();
    rules.fleet_app = null;
    const pre = decidePreDoor({
      rules_text: JSON.stringify(rules),
      path: "fallback",
      comments: [],
      permissions: {},
      sha: HEAD,
      now: new Date("2027-01-01T00:00:00Z"),
    });
    expect(pre.kind).toBe("stop");
    if (pre.kind !== "stop") return;
    expect(pre.decision.outcome).toBe("nothing");
    expect(pre.decision.failed).toBe("rules");
  });

  it("S9-4: closing the hold issue clears the hold too; the runbook recommends removing the label", () => {
    expect(RUNBOOK).not.toContain("Do not close or delete this issue");
    expect(RUNBOOK).not.toContain("Keep the issue open and pinned:");
    const step3 = flat(step(3, "### 4."));
    expect(step3).toContain("closing this issue releases it too");
    const step11 = flat(step(11, "### 12."));
    expect(step11).toContain(
      "Clear the hold by removing the label, and keep the issue open and pinned.",
    );
    expect(step11).toContain("Closing the issue also clears the hold");
    expect(step11).toContain("the gate reopens it on the next hold");
  });

  it("S9-3: Escalation reports a merge without a gate comment only for a pull request that was asked", () => {
    const esc = flat(section("## Escalation", "\n## "));
    expect(esc).not.toMatch(
      /A merged pull request with no gate comment goes to the owner at once \(D-74\)\.$/,
    );
    expect(esc).toMatch(
      /with no gate comment goes to the owner at once, when the gate was asked about it[^.]*\(D-74, D-91\)/,
    );
  });

  it("S9-2: the precondition check can fail on a release without merge-gate", () => {
    const pre = section("## Preconditions", "### Limits");
    expect(pre).not.toContain("merge-gate --help");
    expect(pre).toContain("`pnpm exec dev-tasks --help 2>&1 | grep -q 'merge-gate init'`");
    // The usage text the grep reads names the subcommand.
    expect(readFileSync("bin/dev-tasks.ts", "utf8")).toContain("\n  merge-gate init\n");
  });

  it("S9-9: § 11 names hold as failing, in the gate's order; § 11 narrows who sets a hold; § 10 keeps a fork's branch", () => {
    const step11 = flat(step(11, "### 12."));
    expect(step11).not.toContain("every request is answered `not-merged: hold`");
    expect(step11).toContain(`in the order ${CONDITION_ORDER.join(", ")}`);
    expect(RUNBOOK).not.toContain("Anyone may set a hold");
    expect(step11).toContain("The owner or the coordinator may also set a hold by hand");
    expect(step11).toMatch(
      /In parallel lanes the coordinator, danny,\s+does not: the owner sets it \(D-93\)/,
    );
    expect(flat(step(10, "### 11."))).toContain("a fork's branch is kept");
  });

  it("S9-5: the date stays and a note says how far the walk went", () => {
    expect(RUNBOOK).toContain("last_verified: 2026-12-22");
    const intro = flat(section("# Operate the merge gate", "## Preconditions"));
    expect(intro).toMatch(/walk used a fake `gh` only/);
    expect(intro).toMatch(/first-consumer checks[^.]*are not recorded yet/);
  });

  it("S9-8: task 9.8 is ticked only together with the roadmap row the delivering run updates", () => {
    const tasks = readFileSync("workstream/tasks-merge-gate-release-1-plan.md", "utf8");
    const line = tasks.split("\n").find((l) => l.includes(" 9.8 ")) ?? "";
    const roadmap = readFileSync("docs/roadmap.md", "utf8");
    const row =
      roadmap
        .split("\n")
        .find((l) => l.includes("requirements/prd-merge-gate.md") && /\|\s*1\s*\|/.test(l)) ?? "";
    expect(row).not.toBe("");
    if (/^\s*- \[x\] 9\.8 /.test(line)) {
      expect(row).not.toContain("Not started");
    } else {
      expect(line).toMatch(/^\s*- \[ \] 9\.8 /);
    }
  });

  it("CHANGELOG: the release entry names D-92 and D-93", () => {
    const changelog = readFileSync("CHANGELOG.md", "utf8");
    const entry = changelog.split("\n").find((l) => l.includes("merge gate release 1")) ?? "";
    expect(entry).toContain("(D-92, llipe/dev-tasks-agent-fleet#578)");
    expect(entry).toContain("(D-93)");
  });
});
