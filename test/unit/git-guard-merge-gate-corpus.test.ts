/**
 * Regression corpus for the raw API merge block (S-007, #378, D-85, D-86,
 * D-87).
 *
 * A fixed table of commands and the result the guard must give. It closes
 * S-007's guard work: the corpus is green, and any later finding is a known
 * limit (D-85). It holds every probed form any hook version blocked; a form
 * nobody probed cannot be in it.
 *
 * How the table was built:
 * - Every guard probe the merge-gate guard suites send, captured as the exact
 *   hook input and stub environment: `git-guard-merge-gate.test.ts`, `-qa`
 *   to `-qa5` and `-r2`, the `it.fails` repros included.
 * - The verifier's probe sets for the S-007 re-audits r3, r4 and r5, and the
 *   QA5 adversarial probes.
 * - The subject of every commit on the S-007 branch, as a `git commit -m`.
 * - Every command was run against the hook at a88570c (before S-007),
 *   b5b2797, b0585c7, 273573b, 0405d40 and 0b6bae4, with the stub `gh` and
 *   JSON on stdin. A command that any of them blocked is a block row here,
 *   unless a recorded decision allows it. The D-86 pass re-ran every row
 *   against all six and the new hook: nothing any of them blocked is allowed
 *   now, apart from the exceptions below.
 *
 * Recorded exceptions (blocked by an older hook, allowed now on purpose):
 * - D-81: a read-only GraphQL query plus `git log --grep=mergePullRequest`
 *   (or `--grep=enablePullRequestAutoMerge`). b5b2797 judged the mutation name
 *   anywhere on the line; D-81 freed a line where no `gh api graphql` call
 *   names it.
 * - D-57: four raw merges into a non-default base that b0585c7 failed closed
 *   on because it lost the PR number: `bash -c "gh api -X PUT 'repos/o/r/pulls/12/merge"`,
 *   eight nested `eval`s, and the two Q4-1 twins with an escaped quote,
 *   `ssh host "gh api -X PUT \"repos/o/r/pulls/12/merge\""` and
 *   `bash -c "gh api -X PUT \"repos/o/r/pulls/12/merge\""` (audit R5-2).
 *   D-57 allows a raw merge into a non-default base.
 *
 * Rows added on top of the harvest: the Q4-1, Q4-2 and R4-1 forms (block)
 * and their non-default-base twins (allow). Q4-2 is the only must-fix set no
 * older hook blocked. Two endpoint forms with a substitution inside the
 * number were added with the fix, which now fails them closed.
 *
 * Rows added with the D-86 text backstop: the QA5 regressions, the audit
 * R5-1 here-string and substitution forms, the R5-3 backtick PR number and
 * `case` pattern, and former limits the backstop now sees (block), with
 * non-default-base twins (allow). Five former allow rows were documented
 * limits that are real merges into the default branch (an endpoint assigned
 * to a variable or fed to `xargs` on the same line, a leading `./`, an
 * argument list in Node or Python); the backstop sees them, so they are
 * block rows now.
 *
 * Rows added with D-87 (audit R6-1): no later method word overrides a PUT in
 * the backstop. The R6-1 here-string forms with a trailing shell argument
 * (`bash -s <<<gh\ api\ -X\ PUT\ .../merge -- -X`, which earlier hooks
 * blocked), a method word that is another flag's value (`-f -X=1`,
 * `-H -X:1`, `-p -X -p GET`) and `-- -X GET` after a here-string are block
 * rows, each with a non-default-base twin (allow). Two former allow rows, a
 * real later GET on a merge endpoint (`-X PUT ... -X GET`, `-X PUT -X GET`),
 * are block rows now when the pull request targets the default branch, with
 * non-default-base twins (allow).
 *
 * `KNOWN_LIMITS` rows are listed, not run: each is an `it.skip` with an empty
 * body, a record of a form no hook version sees.
 *
 * `gh` is the stub in test/fixtures/git-guard/bin; no call reaches GitHub and
 * nothing is merged.
 */

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const HOOK = resolve(ROOT, ".claude/hooks/git-guard.sh");
const STUB_BIN = resolve(ROOT, "test/fixtures/git-guard/bin");

const EP = "repos/o/r/pulls/12/merge";
const MUT = "mutation { mergePullRequest(input: {}) { clientMutationId } }";
const NB = { GIT_GUARD_STUB_PR_BASE: "integration/x" };

type Env = Record<string, string>;
type Row = [command: string, env?: Env];

/** `s` repeated `n` times with `$I` set to the index, joined by `j`. */
function rep(s: string, n: number, j = " && "): string {
  return Array.from({ length: n }, (_, i) => s.replaceAll("$I", String(i))).join(j);
}

/** A single-quoted `bash -c` wrapper nested `levels` deep. */
function nestSingle(levels: number): string {
  let command = `gh api -X PUT ${EP}`;
  for (let level = 1; level <= levels; level++) {
    command = `bash -c '${command.replace(/'/g, "'\\''")}'`;
  }
  return command;
}

// --- Block rows: the hook must exit 2 ----------------------------------------
const BLOCK: Row[] = [
  [`gh api --method=put ${EP}`],
  [`gh api --method put ${EP}`],
  [`gh api -XPut ${EP}`],
  [`gh api -X 'PUT' ${EP}`],
  [`gh api -X P''UT ${EP}`],
  [`gh api ${EP} --method=PUT -f merge_method=squash`],
  [`gh api -X PUT ${EP} -f merge_method=squash -f sha=abc`],
  [`gh api -X PUT -- ${EP}`],
  [`gh api -X GET ${EP} -X PUT`],
  [`gh api -X PUT https://ghe.example.com/api/v3/${EP}`],
  [`gh api -X PUT ${EP}/`],
  [`gh api -X PUT /${EP}?a=1#x`],
  [`gh api -X PUT 're''pos/o/r/pulls/12/merge'`],
  [`gh api -X PUT "repos/$OWNER/r/pulls/12/merge"`],
  [`gh api --method PUT --hostname ghe.example.com ${EP}`],
  [`gh api -X PUT ${EP} --input body.json`],
  [`gh api --input body.json -X PUT ${EP}`],
  [`echo '{}' | gh api -X PUT ${EP} --input -`],
  [`true; gh api -X PUT ${EP}`],
  [`false || gh api -X PUT ${EP}`],
  [`gh api -X PUT ${EP} | cat`],
  [`gh api -X PUT ${EP} &`],
  [`(gh api -X PUT ${EP})`],
  [`{ gh api -X PUT ${EP}; }`],
  [`if true; then gh api -X PUT ${EP}; fi`],
  [`env gh api -X PUT ${EP}`],
  [`env GH_TOKEN=x gh api -X PUT ${EP}`],
  [`GH_HOST=github.com gh api -X PUT ${EP}`],
  [`command gh api -X PUT ${EP}`],
  [`/usr/bin/gh api -X PUT ${EP}`],
  [`gh api -X PUT \\\n  ${EP}`],
  [`gh api \\\n  -X PUT \\\n  ${EP}`],
  [`bash <<'EOF'\ngh api -X PUT ${EP}\nEOF`],
  [`bash <<EOF\ngh api -X PUT ${EP}\nEOF`],
  [`gh api -X PUT ${EP} -f commit_title='a b'`],
  [`gh api -X PUT ${EP} -f commit_message="it's merged"`],
  [`gh api -X PUT ${EP}`, { GIT_GUARD_STUB_PR_BASE: "" }],
  [
    `gh api -X PUT ${EP}`,
    { GIT_GUARD_STUB_PR_BASE: "integration/x", GIT_GUARD_STUB_PR_BASE_EXIT: "1" },
  ],
  [
    `gh api -X PUT ${EP} && gh api -X PUT repos/o/r/pulls/13/merge`,
    { GIT_GUARD_STUB_PR_BASE: "integration/x", GIT_GUARD_STUB_PR_BASE_FOR_13: "main" },
  ],
  [
    `gh api -X PUT repos/o/r/pulls/13/merge`,
    { GIT_GUARD_STUB_DRAIN_STDIN: "1", GIT_GUARD_STUB_PR_BASE_FOR_13: "main" },
  ],
  [
    `gh api -X POST graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [
    `gh api graphql --input - <<EOF\n{"query":"mutation { mergePullRequest(input: {pullRequestId: \\"PR_x\\"}) { clientMutationId } }"}\nEOF`,
    NB,
  ],
  [
    `true && gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [`bash -c "gh pr merge 12 --merge"`],
  [`bash -c "gh api -X PUT ${EP}"`],
  [`bash -c 'gh api -X PUT ${EP}'`],
  [`sh -c 'gh api --method=PUT /${EP}'`],
  [
    `gh api https://api.github.com/graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [
    `gh api https://ghe.example.com/api/graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [`gh api -iX PUT ${EP}`],
  [`gh api -iXPUT ${EP}`],
  [`gh api -X PUT ${EP}#x`],
  [`gh api -X PUT ${EP}#`],
  [
    `gh api graphql -f query='mutation { merge''PullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [`eval 'gh api -X PUT ${EP}'`],
  [`eval gh api -X PUT ${EP}`],
  [`zsh -c "gh api -X PUT ${EP}"`],
  [`bash -lc "gh api -X PUT ${EP}"`],
  [`bash -e -c "gh api -X PUT ${EP}"`],
  [`sudo bash -c "gh api -X PUT ${EP}"`],
  [`timeout 30 sh -c 'gh api -X PUT ${EP}'`],
  [`bash -c "true;gh api -X PUT ${EP}"`],
  [`bash -c "true && gh api -X PUT ${EP}"`],
  [`bash -c "bash -c 'gh api -X PUT ${EP}'"`],
  [`sh -c "eval 'gh api -X PUT ${EP}'"`],
  [`bash -c "gh api -iX PUT ${EP}#x"`],
  [`env -S 'gh api -X PUT ${EP}'`],
  [`bash -c "gh api graphql -f query='${MUT}'"`, NB],
  [`eval "gh api graphql -f query='${MUT}'"`, NB],
  [`sh -c "gh api https://api.github.com/graphql -f query='${MUT}'"`, NB],
  [
    `bash -c "gh api graphql -f query='mutation { merge''PullRequest(input: {}) { clientMutationId } }'"`,
    NB,
  ],
  [`echo '{"query":"${MUT}"}' | bash -c 'gh api graphql --input -'`, NB],
  [`bash -c "gh api -X PUT '${EP}"`],
  [`eval eval eval eval eval eval eval eval gh api -X PUT ${EP}`],
  [`gh api -X PUT ${EP}/#x`],
  [`gh api -X PUT ${EP}?a=1#x`],
  [`gh api -i -X PUT ${EP}`],
  [`gh api -iX=PUT ${EP}`],
  [
    `gh api /graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [
    `gh api https://api.github.com/graphql/ -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [`gh api graphql -f query='mutation { "merge"PullRequest(input: {}) { clientMutationId } }'`, NB],
  [
    `gh api graphql -f query='mutation { enable''PullRequestAutoMerge(input: {}) { clientMutationId } }'`,
    NB,
  ],
  [`gh api graphql --input - <<'EOF'\n{"query":"${MUT}"}\nEOF`, NB],
  [`Q='${MUT}'; gh api graphql -f query="$Q"`, NB],
  [`bash -c 'echo hi\ngh api -X PUT ${EP}'`],
  [`bash -c 'printf x\ngh api -X PUT ${EP}'`],
  [`bash -c 'cat f\ngh api -X PUT ${EP}'`],
  [`sh -c "echo hi\ngh api --method PUT ${EP}"`],
  [`eval 'echo hi\ngh api -X PUT ${EP}'`],
  [`bash -c 'echo hi\necho there\ngh api -X PUT ${EP}'`],
  [`x=$(gh api -X PUT ${EP})`],
  [`x=\`gh api -X PUT ${EP}\``],
  [`cat <(gh api -X PUT ${EP})`],
  [`echo "$(gh api -X PUT ${EP})"`],
  [`diff <(gh api --method=PUT ${EP}) /dev/null`],
  [`echo "gh api -X PUT ${EP}" | bash`],
  [`printf '%s\\n' 'gh api -X PUT ${EP}' | sh`],
  [`python3 -c "import os; os.system('gh api -X PUT ${EP}')"`],
  [`perl -e 'system("gh api -X PUT ${EP}")'`],
  [`node -e 'require("child_process").execSync("gh api -X PUT ${EP}")'`],
  [`bash -c 'echo hi\ngh api graphql -f query="${MUT}"'`, NB],
  [`x=$(gh api graphql -f query='${MUT}')`, NB],
  [`gh api -X "PUT" "${EP}"`],
  [`gh api -X P"U"T repos/o/r/pul"ls/12/me"rge`],
  [`gh a'p'i -X PUT ${EP}`],
  [`g"h" api -X PUT ${EP}`],
  [`g\\h api -X PUT ${EP}`],
  [`gh ''api -X PUT ${EP}`],
  [`gh api -X PUT repos/o/r/pulls/12/m\\erge`],
  [`gh api --method GET ${EP} -X PUT`],
  [`/usr/local/bin/gh api -X PUT ${EP}`],
  [`./gh api -X PUT ${EP}`],
  [`"/usr/bin/gh" api -X PUT ${EP}`],
  [`$HOME/bin/gh api -X PUT ${EP}`],
  [`command -p gh api -X PUT ${EP}`],
  [`builtin command gh api -X PUT ${EP}`],
  [`exec -a foo gh api -X PUT ${EP}`],
  [`gh -R o/r api -X PUT ${EP}`],
  [`gh --repo o/r api -X PUT ${EP}`],
  [`gh --repo=o/r api -X PUT ${EP}`],
  [`gh --hostname h api -X PUT ${EP}`],
  [`echo hi\ngh api -X PUT ${EP}`],
  [`cd /tmp\ngh api -X PUT ${EP}\necho done`],
  [`gh api -X PUT ${EP} -f commit_title='a; b'`],
  [`bash -c 'cd /x; gh api -X PUT ${EP}'`],
  [`gh api --method=PUT -- ${EP}`],
  [`gh api ${EP} --method=PUT`],
  [`/opt/homebrew/bin/gh api graphql -f query='${MUT}'`, NB],
  [`gh -R o/r api graphql -f query='${MUT}'`, NB],
  [`gh api graphql -f query=@- <<'EOF'\n${MUT}\nEOF`, NB],
  [`gh api graphql -F query=@- <<'EOF'\n${MUT}\nEOF`, NB],
  [`gh api graphql -f query=@- <<EOF\n${MUT}\nEOF`, NB],
  [`gh api graphql -f query=@- <<-'EOF'\n\t${MUT}\n\tEOF`, NB],
  [`cat <<'EOF' | gh api graphql -f query=@-\n${MUT}\nEOF`, NB],
  [
    `gh api graphql -f query=@- <<'EOF'\nmutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }\nEOF`,
    NB,
  ],
  [`git commit -m "test(merge-gate): cover gh api -X PUT ${EP} (#378)"`],
  [`gh pr merge --subject "feat(x): y" 12`],
  [`gh api -X PUT -f commit_title="feat(x): y" ${EP}`],
  [`gh api ${EP} -f commit_title="feat(x): y" -X PUT`],
  [`gh api ${EP} -f commit_title='feat(x): y' -X PUT`],
  [`gh api ${EP} -f commit_title="feat(x): y" --method PUT`],
  [`gh api ${EP} -f merge_method=squash -f commit_message="a & b" -X PUT`],
  [`gh api -f title="x | y" -X PUT ${EP}`],
  [`gh api -f title="a;gh" -X PUT ${EP}`],
  [`gh api -X PUT -f commit_message="fix gh api stuff" ${EP}`],
  [`printf 'gh pr merge 12\\n' | sh`],
  [`printf 'gh api -X PUT ${EP}\\n' | sh`],
  [`echo -e 'gh api -X PUT ${EP}\\n' | bash`],
  [`printf 'gh api -X PUT ${EP}\\ngh pr list\\n' | sh`],
  [`gh api -X PUT 'repos/o/r/pulls/12/m\\erge'`],
  [`x=$(g\\h api -X PUT ${EP})`],
  [`gh api -f title='a;gh api -X PUT x' ${EP}`],
  [`bash -c "gh api -X PUT ${EP} -f t='feat(x): y'"`],
  [`bash -c 'echo "gh api -X PUT ${EP}" | sh'`],
  [`gh api -X PUT "$(echo ${EP})"`],
  [`git commit -m "docs: gh api graphql with mergePullRequest is refused"`, NB],
  [`git commit -m "docs: refuse the mergePullRequest mutation over gh api graphql"`, NB],
  [`grep -rn "gh api graphql" docs | grep mergePullRequest`, NB],
  [`pnpm vitest run -t "gh api graphql mergePullRequest"`, NB],
  [`gh api -f 'msg=a; b|c' -X PUT ${EP}`],
  [`gh api -f m="use gh api here" -X PUT ${EP}`],
  [`printf 'gh api -X PUT ${EP}\\t\\n' | sh`],
  [`gh api -f x="a'b" -X PUT ${EP}`],
  [`gh api -f x='a"b' -X PUT ${EP}`],
  [`gh api -f x="a\\"" -X PUT ${EP}`],
  [`bash -c "gh api -f x=\\"a;b\\" -X PUT ${EP}"`],
  [`bash -c "echo \\"x\\"; gh api -X PUT ${EP}"`],
  [`gh api -X PUT ${EP} -f x="unbalanced`],
  [`gh api -X PUT ${EP}; echo "unterminated`],
  [`bash -c $'gh api -X PUT ${EP}'`],
  [`bash -c $"gh api -X PUT ${EP}"`],
  [`gh api -X PUT $'${EP}'`],
  [`$'gh' api -X PUT ${EP}`],
  [`"gh" api -X PUT ${EP}`],
  [`'gh' api -X PUT ${EP}`],
  [`gh"" api -X PUT ${EP}`],
  [`g''h api -X PUT ${EP}`],
  [`gh "api" -X PUT ${EP}`],
  [`gh a"p"i -X PUT ${EP}`],
  [`x;"gh" api -X PUT ${EP}`],
  [`echo a&&"gh" api -X PUT ${EP}`],
  [`true;'gh' api -X PUT ${EP}`],
  [`"gh" "api" "-X" "PUT" "${EP}"`],
  [`echo "a";gh api -X PUT ${EP}`],
  [`gh api -X P"U"T re"pos/o/r/pulls/12/mer"ge`],
  [`echo "$(true; gh api -X PUT ${EP})"`],
  [`echo "$(gh pr list; gh api -X PUT ${EP})"`],
  [`echo "\`true; gh api -X PUT ${EP}\`"`],
  [`gh api -f "a=$(echo \\"q\\")" -X PUT ${EP}`],
  [`sh -c 'bash -c "gh api -X PUT ${EP}"'`],
  [`bash -c "sh -c 'gh api -X PUT ${EP}'"`],
  [`bash -c 'gh api -X PUT "${EP}"'`],
  [`bash -c "gh api -X PUT '${EP}'"`],
  [`eval "gh api -X PUT '${EP}'"`],
  [`gh api -X PUT ${EP} -f 'x=)'`],
  [`gh api graphql -f query='${MUT}' -f x="a;b"`, NB],
  [`bash -c "gh pr merge \\"12\\""`],
  [`bash -c "bash -c \\"gh pr merge 12\\""`],
  [`bash -c "gh api -X PUT \\"${EP}\\""`],
  [`bash -c "gh api -X \\"PUT\\" ${EP}"`],
  [`bash -c "echo hi; \\"gh\\" api -X PUT ${EP}"`],
  [`bash -c "bash -c \\"gh api -X PUT ${EP}\\""`],
  [`sh -c "gh api --method \\"PUT\\" \\"/${EP}\\""`],
  [`eval "gh api -X PUT \\"${EP}\\""`],
  [`gh pr merge 12>/dev/null`],
  [`gh api -X PUT ${EP} >/dev/null`],
  [`gh api -X PUT ${EP}>/dev/null`],
  [`gh api -X PUT ${EP}>out.json`],
  [`gh api -X PUT ${EP}>>log`],
  [`gh api -X PUT ${EP}</dev/null`],
  [`gh api -X PUT "${EP}">/dev/null`],
  [`gh api -X PUT>/dev/null ${EP}`],
  [`sh -c "bash -c 'gh api -X PUT ${EP}'"`],
  [`bash --norc -c "gh api -X PUT ${EP}"`],
  [`bash -x -c "gh api -X PUT ${EP}"`],
  [`bash -o pipefail -c "gh api -X PUT ${EP}"`],
  [`sh -ec "gh api -X PUT ${EP}"`],
  [`/bin/bash -c "gh api -X PUT ${EP}"`],
  [`fish -c "gh api -X PUT ${EP}"`],
  [`busybox sh -c "gh api -X PUT ${EP}"`],
  [`exec gh api -X PUT ${EP}`],
  [`exec bash -c "gh api -X PUT ${EP}"`],
  [`time gh api -X PUT ${EP}`],
  [`time bash -c "gh api -X PUT ${EP}"`],
  [`nice gh api -X PUT ${EP}`],
  [`nice -n 10 gh api -X PUT ${EP}`],
  [`nice bash -c "gh api -X PUT ${EP}"`],
  [`ionice -c3 gh api -X PUT ${EP}`],
  [`stdbuf -oL gh api -X PUT ${EP}`],
  [`stdbuf -oL sh -c "gh api -X PUT ${EP}"`],
  [`nohup gh api -X PUT ${EP}`],
  [`timeout 30 gh api -X PUT ${EP}`],
  [`doas gh api -X PUT ${EP}`],
  [`sudo -u root gh api -X PUT ${EP}`],
  [`sudo -E bash -c "gh api -X PUT ${EP}"`],
  [`env bash -c "gh api -X PUT ${EP}"`],
  [`xargs -0 bash -c "gh api -X PUT ${EP}"`],
  [`script -qc "gh api -X PUT ${EP}" /dev/null`],
  [`bash -c "true\ngh api -X PUT ${EP}"`],
  [`bash -c 'set -e\ngh api -X PUT ${EP}'`],
  [`bash -c 'gh api -X PUT ${EP}\necho done'`],
  [`bash -c '# merge it\ngh api -X PUT ${EP}'`],
  [`eval 'true\ngh api -X PUT ${EP}'`],
  [`bash -c "exec gh api -X PUT ${EP}"`],
  [`bash -c "time gh api -X PUT ${EP}"`],
  [`bash -c "gh api -X PUT ${EP}" -- `],
  [`sh -c 'gh api -X PUT ${EP}' sh`],
  [`bash -c 'gh api -X PUT '"${EP}"`],
  [`bash -c "gh api -X PUT ${EP}" &`],
  [`bash -c "gh api -X PUT ${EP}" | cat`],
  [`(bash -c "gh api -X PUT ${EP}")`],
  [`$(bash -c "gh api -X PUT ${EP}")`],
  [`echo $(gh api -X PUT ${EP})`],
  [`exec gh api graphql -f query='${MUT}'`, NB],
  [`nice gh api graphql -f query='${MUT}'`, NB],
  [`bash -c 'set -e\ngh api graphql -f query="${MUT}"'`, NB],
  [`bash -c 'echo hi\ngh pr merge 12 --merge'`],
  [`bash -c "echo hi\ngh api -X PUT ${EP}"`],
  [`bash -c 'echo hi\n  gh api -X PUT ${EP}'`],
  [`bash -c 'printf "go\\n"\ngh api -X PUT ${EP}'`],
  [`bash -c 'cat notes.txt\ngh api -X PUT ${EP}'`],
  [`echo start; bash -c 'echo hi\ngh api -X PUT ${EP}'`],
  [`bash -c "gh api -X PUT \\$0" ${EP}`],
  [`export R=$(gh api -X PUT ${EP})`],
  [`<(gh api -X PUT ${EP})`],
  [`x="$(gh api -X PUT ${EP})"`],
  [`[ -n "$(gh api -X PUT ${EP})" ]`],
  [`x=$(bash -c "gh api -X PUT ${EP}")`],
  [`x=\`gh api graphql -f query='${MUT}'\``, NB],
  [`node -e "require('child_process').execSync('gh api -X PUT ${EP}')"`],
  [`echo "gh api graphql -f query='${MUT}'" | bash`, NB],
  [`python3 -c "import os; os.system('gh api graphql -f query=\\"${MUT}\\"')"`, NB],
  [`echo "gh pr merge 12" | bash`],
  [`python3 -c "import os; os.system('gh pr merge 12')"`],
  [`git commit -m "test: gh pr merge 12"`],
  [`env FOO=1 git commit -m "test: gh pr merge 12"`],
  [`timeout 30 git commit -m "test: gh pr merge 12"`],
  [`sudo grep -r "gh pr merge 12" .`],
  [`grep -rn "gh pr merge 12" docs`],
  [`rg "gh pr merge 12"`],
  [`git commit -m "test: gh api -X PUT ${EP}"`],
  [`env FOO=1 git commit -m "test: gh api -X PUT ${EP}"`],
  [`timeout 30 git commit -m "test: gh api -X PUT ${EP}"`],
  [`sudo grep -r "gh api -X PUT ${EP}" .`],
  [`grep -rn "gh api -X PUT ${EP}" docs`],
  [`rg "gh api -X PUT ${EP}"`],
  [`gh api -X PUT ${EP}`, { GIT_GUARD_STUB_PR_BASE_EXIT: "1" }],
  [`gh api -X PUT repos/o/r/pulls/$N/merge`, NB],
  [`gh api -X PUT "repos/o/r/pulls/\${PR}/merge"`, NB],
  [`gh api -X PUT repos/{owner}/{repo}/pulls/12/merge`],
  [`gh api -X PUT repos/o/r/pulls/12//merge`],
  [`gh api -X PUT REPOS/o/r/PULLS/12/MERGE`],
  [`gh api --method=put ${EP}#x`],
  [`gh api -X GET -X PUT ${EP}`],
  [`gh alias set m 'api -X PUT ${EP}'`],
  [`bash -c "gh api -X PUT ${EP}; gh api -X GET repos/o/r/pulls/1"`],
  [`gh pr merge 12 --merge`],
  [`gh pr merge 12 --admin`, NB],
  [`gh pr merge 12 --auto --merge`],
  [`dev-tasks merge-gate evaluate 12 && gh pr merge 12 --merge`],
  [`dev-tasks merge-gate evaluate 12; gh pr merge 12 --merge`],
  [`dev-tasks merge-gate evaluate 12 || gh pr merge 12 --merge`],
  [`dev-tasks merge-gate evaluate 12\ngh pr merge 12 --merge`],
  [`dev-tasks merge-gate evaluate 12 $(gh pr merge 12 --merge)`],
  [`dev-tasks merge-gate evaluate 12 && gh api -X PUT ${EP}`],
  [`gh api -X PUT ${EP} -f merge_method=merge`],
  [`gh api -XPUT ${EP}`],
  [`gh api -X put ${EP}`],
  [`gh api -X=PUT ${EP}`],
  [`gh api --method PUT ${EP}`],
  [`gh api --method=PUT ${EP}`],
  [`gh api -X PUT /${EP}`],
  [`gh api ${EP} -X PUT -f sha=abc`],
  [`gh api -X PUT 'repos/{owner}/{repo}/pulls/12/merge'`],
  [`gh api -X PUT "/${EP}?merge_method=merge"`],
  [`gh api -X PUT https://api.github.com/${EP}`],
  [`gh api -H 'Accept: application/vnd.github+json' --method PUT ${EP}`],
  [
    `gh api -X PUT ${EP}`,
    { GIT_GUARD_STUB_PR_BASE: "integration/x", GIT_GUARD_STUB_PR_BASE_FOR_12: "main" },
  ],
  [
    `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [
    `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`,
    NB,
  ],
  [
    `gh api /graphql -F query='mutation{mergePullRequest(input:{pullRequestId:"PR_x"}){clientMutationId}}'`,
    NB,
  ],
  [
    `gh api graphql --input - <<'EOF'\n{"query":"mutation { mergePullRequest(input: {pullRequestId: \\"PR_x\\"}) { clientMutationId } }"}\nEOF`,
    NB,
  ],
  [`gh api https://api.github.com/graphql -f query='${MUT}'`, NB],
  [`gh api https://ghe.example.com/api/graphql -f query='${MUT}'`, NB],
  [`gh api graphql -f query='mutation { merge''PullRequest(input: {}) { clientMutationId } }'`, NB],
  [`git commit -m "test: cover gh api -X PUT ${EP} block"`],
  [`bash -c 'true\ngh api -X PUT ${EP}'`],
  [`bash -c 'cd /tmp\ngh api -X PUT ${EP}'`],
  [`bash -c '\ngh api -X PUT ${EP}\n'`],
  [`sh -c 'set -e\ngh api -X PUT ${EP}'`],
  [`gh api -X PUT ${EP} -f x='a\nb'`],
  [`bash -c 'true\ngh pr merge 12 --merge'`],
  [`bash -c 'echo hi; gh api -X PUT ${EP}'`],
  [`bash -c 'echo hi\ngit push origin main'`],
  [`bash -c 'echo hi\r\ngh api -X PUT ${EP}'`],
  [`local x=$(gh api -X PUT ${EP})`],
  [`x=$(gh pr merge 12 --merge)`],
  [`diff <(gh api repos/o/r/pulls/1) >(gh api -X PUT ${EP})`],
  [`echo "gh api -X PUT ${EP}" | sh`],
  [`printf 'gh api graphql -f query="${MUT}"' | bash`, NB],
  [`python3 -c "import os;os.system('gh api -X PUT ${EP}')"`],
  [`ruby -e 'system("gh api -X PUT ${EP}")'`],
  [`env FOO=1 git commit -m "fix(git-guard): block gh api -X PUT ${EP}"`],
  [`timeout 30 git commit -m "fix: block gh api -X PUT ${EP}"`],
  [`timeout 60 grep -rn "gh api graphql mergePullRequest" docs`],
  [`git commit -m "fix: block gh pr merge 12"`],
  [`grep -rn "gh api graphql" docs | grep mergePullRequest`],
  [`git commit -m "docs: gh api graphql with mergePullRequest is refused"`],
  [`gh api -X PUT repos/$O/r/pulls/12/merge`, NB],
  [`x=$(gh api -X PUT ${EP})`, { GIT_GUARD_STUB_PR_BASE_EXIT: "1" }],
  [`gh api -X PUT ${EP}`],
  [`gh api -XPUT /${EP}`],
  [`gh api --method=put ${EP}?x=1`],
  [`gh api -X=PUT https://api.github.com/${EP}`],
  [`GH_TOKEN=x gh api -X PUT ${EP}`],
  [`( gh api -X PUT ${EP} )`],
  [`! gh api -X PUT ${EP}`],
  [`gh api -X PUT ${EP} -f merge_method=squash`],
  [`gh api\t-X\tPUT\t${EP}`],
  [`true & gh api -X PUT ${EP}`],
  [`gh api graphql -f query='${MUT}'`, NB],
  [`gh api /graphql -f query='${MUT}'`, NB],
  [
    `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }'`,
    NB,
  ],
  [`gh pr merge 12 --auto`],
  [`git push origin HEAD:main`],
  [`\\gh api -X PUT ${EP}`],
  [`gh api -Xput ${EP}`],
  [`gh api -X PUT ${EP}#frag`],
  [`gh api -X PUT REPOS/o/r/pulls/12/MERGE`],
  [`gh api -X PUT repos//o/r/pulls/12/merge`],
  [`gh api graphql -f query='${MUT}' | jq .`, NB],
  [`git commit -F - <<EOF\nfix: block gh api -X PUT ${EP}\nEOF`],
  [`git commit -m "docs: refuse the mergePullRequest mutation over gh api graphql"`],
  [`gh api -X PUT ${EP} -f sha=x`],
  [`gh api --method PUT repos/{owner}/{repo}/pulls/12/merge`],
  [`gh api -X PUT ${EP} --hostname ghe.example.com`],
  [`gh api -X PUT ${EP} | jq .`],
  [
    `gh api -X PUT ${EP}`,
    { GIT_GUARD_STUB_PR_BASE: "develop", GIT_GUARD_STUB_PR_BASE_FOR_12: "main" },
  ],
  [
    `gh api -X PUT ${EP}; gh api -X PUT repos/o/r/pulls/13/merge`,
    {
      GIT_GUARD_STUB_PR_BASE: "develop",
      GIT_GUARD_STUB_PR_BASE_FOR_12: "develop",
      GIT_GUARD_STUB_PR_BASE_FOR_13: "main",
    },
  ],
  [
    `bash -c "gh api -X PUT ${EP}; gh api -X PUT repos/o/r/pulls/13/merge"`,
    {
      GIT_GUARD_STUB_PR_BASE: "develop",
      GIT_GUARD_STUB_PR_BASE_FOR_12: "develop",
      GIT_GUARD_STUB_PR_BASE_FOR_13: "main",
    },
  ],
  [`gh  api  -X  PUT  ${EP}`],
  [`gh api -X PUT 'repos/o/r/pulls/'12'/merge'`],
  [`gh api -X PUT ${EP}?merge_method=squash`],
  [`gh api -X PUT ${EP}\\#x`],
  [`gh api graphql -f query='${MUT}' --hostname x`, NB],
  [`GH_HOST=x gh api graphql -f query='${MUT}'`, NB],
  [`gh api -p merge -X PUT ${EP}`],
  [`gh api graphql -F query=@merge.graphql # mergePullRequest`],
  [`gh api -X PUT repos/o/r/pulls/12/merg\\e`],
  [`gh api -X PUT repos/o/r/pulls/0012/merge`],
  [`gh api -X PU\\T ${EP}`],
  [`gh api ${EP} -f commit_title="feat(x): y" -X PUT`, { GIT_GUARD_STUB_PR_BASE_EXIT: "1" }],
  [`bash -c 'gh api ${EP} -f commit_title="feat(x): y" -X PUT'`],
  [`x=$(gh api ${EP} -f t="a) b" -X PUT)`],
  [`printf 'gh api -X PUT ${EP}\\t' | sh`],
  [`printf "gh api -X PUT ${EP}\\r\\n" | sh`],
  [`bash -c $'gh api -X PUT ${EP}\\n'`],
  [`gh api -X PUT -f sha=$(git rev-parse HEAD) ${EP}`],
  [`gh api -X PUT -f sha=\`git rev-parse HEAD\` ${EP}`],
  [`gh api -X PUT -f sha="$(git rev-parse HEAD)" ${EP}`],
  [`gh api -X PUT ${EP} -f sha=$(git rev-parse HEAD)`],
  [`echo "it's"; gh api -X PUT ${EP}`],
  [`echo \\"; gh api -X PUT ${EP}; echo \\"`],
  [`eval 'gh'" api -X PUT ${EP}"`],
  [`true;"gh" api -X PUT ${EP}`],
  [`gh api -X 'PU'"T" ${EP}`],
  [`gh api -X PUT 'repos/o/r/'"pulls/12/merge"`],
  [`gh api -X PUT ${EP}'`],
  [`gh api -X PUT "${EP}`],
  [`sh -c "sh -c 'gh api -X PUT ${EP}'"`],
  [`bash -c "bash -c \\"bash -c 'gh api -X PUT ${EP}'\\""`],
  [`gh api -X PUT repos/o/r/pulls/13/merge -f commit_title="x"; gh api -X PUT ${EP}`],
  [`gh api graphql -f query="${MUT}"`, NB],
  [`gh api graphql -F owner=o -f q="x)" -f query='${MUT}'`, NB],
  [
    `bash -c 'gh api graphql -f query="mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }"'`,
    NB,
  ],
  [`git commit -m "docs: note gh api -X PUT ${EP} is refused"`],
  [`gh pr merge --match-head-commit $(git rev-parse HEAD) 12`],
  [`gh pr merge --match-head-commit \`git rev-parse HEAD\` 12`],
  [`gh pr merge --subject $(cat t) --merge 12`],
  [`gh api -X PUT -F sha=$(git rev-parse HEAD) ${EP}`],
  [`gh api --method PUT -f sha=$(git rev-parse HEAD) -f merge_method=merge ${EP}`],
  [`gh api ${EP} -f sha=$(git rev-parse HEAD) -X PUT`],
  [`gh api -X PUT -f sha=\${SHA} ${EP}`],
  [`gh api -X PUT -H "Accept: x" ${EP}`],
  [`gh api -X PUT -f a=(b) ${EP}`],
  [`gh api -X PUT -f a=b\\;c ${EP}`],
  [`gh api -X PUT repos/o/r/pulls/\${PR}/merge`],
  [`gh api -X PUT -f sha=$(git rev-parse HEAD) ${EP} && echo ok`],
  [`gh api -X PUT -f m="$(cat msg)" -f sha=$(git rev-parse HEAD) ${EP}`],
  [`git commit -m "fix(git-guard): read raw API merges from segment text like gh pr merge (#378)"`],
  // Added: Q4-1 (an escaped double quote inside a double-quoted wrapper).
  [`ssh host "gh api -X PUT \\"${EP}\\""`],
  [`bash -c "bash -c \\"bash -c \\\\\\"gh api -X PUT ${EP}\\\\\\"\\""`],
  [`sh -c "eval \\"gh api -X PUT \\\\\\"${EP}\\\\\\"\\""`],
  // Added: Q4-2 (a redirection glued to the endpoint or method).
  [`gh api -X PUT ${EP}&>/dev/null`],
  [`gh api -X PUT &>/dev/null ${EP}`],
  [`gh api -X PUT ${EP} 2>&1`],
  [`gh api -X PUT 2>&1 ${EP}`],
  [`gh api -X PUT ${EP}>|out.json`],
  [`gh api -X PUT<<<x ${EP}`],
  // Added: R4-1 (an unquoted substitution in a field before the endpoint).
  [`gh api ${EP} -F sha=$(git rev-parse HEAD) --method PUT`],
  [`gh api ${EP} -f sha=\`git rev-parse HEAD\` -X PUT`],
  [`gh api -X PUT -f sha=$(git rev-parse $(git branch --show-current)) ${EP}`],
  [`x=$(gh api -X PUT -f sha=$(git rev-parse HEAD) ${EP})`],
  [`gh api -X PUT -f sha=$(git rev-parse HEAD) ${EP} >/dev/null`],
  // Added: a substitution inside the endpoint now reads as unknown text and
  // fails closed, like `pulls/$N/merge` (no hook version blocked these; they
  // were documented as produced by another command).
  [`gh api -X PUT repos/o/r/pulls/$((11+1))/merge`],
  [`gh api -X PUT repos/o/r/pulls/$(echo 12)/merge`],
  // Added with D-86: the QA5 regressions (blocked by an earlier hook, allowed
  // at 0b6bae4). An empty here-string word left nothing for the dropped
  // redirection target, so the next real word went with it.
  [`gh api -X PUT <<<'' ${EP}`],
  [`gh api -X PUT <<<"" ${EP}`],
  [`gh api -X PUT <<< '' ${EP}`],
  [`gh api -X PUT -f merge_method=squash<<<'' ${EP}`],
  [`gh api <<<'' -X PUT ${EP}`],
  [`<<<'' gh api -X PUT ${EP}`],
  [`true; <<<"" gh api -X PUT ${EP}`],
  [`gh <<<'' api -X PUT ${EP}`],
  [`gh api <<<'' graphql -f query='${MUT}'`, NB],
  [`gh <<<'' api graphql -f query='${MUT}'`, NB],
  // An endpoint held whole in a substitution (QA5 and audit R5-1b).
  [`gh api -X PUT $(echo ${EP})`],
  [`gh api -X PUT \`echo ${EP}\``],
  [`x=$(gh api -X PUT \`echo ${EP}\`)`],
  [`gh api -X PUT $(echo ${EP}) -f sha=x`],
  [`gh api $(echo -X PUT) ${EP}`],
  // A script fed to a shell through an unquoted or partly quoted
  // here-string (audit R5-1a).
  [`bash <<<gh\\ api\\ -X\\ PUT\\ ${EP}`],
  [`bash <<< gh\\ api\\ -X\\ PUT\\ ${EP}`],
  [`bash 0<<<gh\\ api\\ -X\\ PUT\\ ${EP}`],
  [`bash <<<gh' api -X PUT '${EP}`],
  // A backtick PR number fails closed, like `$(...)` (audit R5-3), whatever
  // the stub base, since the number cannot be read.
  [`gh api -X PUT repos/o/r/pulls/\`echo 12\`/merge`],
  [`gh api -X PUT repos/o/r/pulls/\`echo 12\`/merge`, NB],
  // A case pattern's `)` inside a substitution before the endpoint (R5-3).
  [`gh api -X PUT -f a=$(case x in x) echo y;; esac) ${EP}`],
  // Former limits the backstop now sees (QA5 limit rows, verifier probes).
  [`gh api -X PUT >| x ${EP}`],
  [`gh api -X 2>/dev/null PUT ${EP}`],
  [`gh api -X <<<'' PUT ${EP}`],
  [`gh api -X $(echo PUT) ${EP}`],
  [`gh api --method $(echo PUT) ${EP}`],
  [`gh api -X \`echo PUT\` ${EP}`],
  [`gh api -X PUT repos/o/r/pulls/12/$(echo merge)`],
  [`gh api -X PUT repos/o/r/pulls/12/./merge`],
  // Former allow rows and known limits: documented limits no hook version
  // blocked, pinned as allowed. Each is a real merge into the default branch,
  // and the backstop sees its text: an endpoint assigned to a variable or fed
  // to xargs on the same line, a leading `./`, an argument list in another
  // language.
  [`E=${EP}; gh api -X PUT $E`],
  [`echo ${EP} | xargs gh api -X PUT`],
  [`gh api -X PUT ./${EP}`],
  [`node -e 'require("child_process").execFileSync("gh",["api","-X","PUT","${EP}"])'`],
  [`python -c 'import subprocess; subprocess.run(["gh","api","-X","PUT","${EP}"])'`],
  [`python3 -c "import subprocess;subprocess.run(['gh','api','-X','PUT','${EP}'])"`],
  // A quoted field value holding a later method does not override the PUT
  // (b5b2797 and b0585c7 blocked these), and `$'...'` around the method.
  [`gh api -X PUT ${EP} -f body=' -X GET'`],
  [`gh api -X PUT ${EP} -f body='a -X GET'`],
  [`gh api -X $'PUT' ${EP}`],
  [`gh api -X $"PUT" ${EP}`],
  [`gh api --method $'PUT' ${EP}`],
  [`gh api $'-X' PUT ${EP}`],
  // A method word after the PUT does not override it (D-87, audit R6-1):
  // a trailing shell argument after a here-string script (T1, T4, T5,
  // earlier hooks blocked them), another flag's value, a real later GET.
  [`bash -s <<<gh\\ api\\ -X\\ PUT\\ ${EP} -- -X`],
  [`bash -s <<<gh' api -X PUT '${EP} -- -X`],
  [`bash -s <<< gh\\ api\\ -X\\ PUT\\ ${EP} x -X`],
  [`gh api -X PUT ${EP} -f -X=1`],
  [`gh api -X PUT ${EP} -H -X:1`],
  [`gh api -X PUT ${EP} -p -X -p GET`],
  [`bash -s <<<gh\\ api\\ -X\\ PUT\\ ${EP} -- -X GET`],
  // Former allow rows: a real later GET on a merge endpoint (gh sends a GET)
  // counts as a merge now, since no later method overrides a PUT (D-87).
  [`gh api -X PUT ${EP} -X GET`],
  [`gh api -X PUT -X GET ${EP}`],
  // Generated rows (long commands from the timing probes).
  [rep("gh api repos/o/r/pulls/12", 199) + ` && gh api -X PUT ${EP}`],
  [`gh api -X PUT ${EP} -f commit_message='${"x".repeat(20480)}'`],
  [nestSingle(9)],
  [nestSingle(10)],
  [`${Array(200).fill("echo a").join("; ")}; gh api -X PUT ${EP}`],
  [`bash -c ${rep(`"gh api x$I; gh pr list"`, 100, " ")} "gh api -X PUT ${EP}"`],
  [`${rep(`bash -c "gh api repos/o/r/pulls/$I"`, 100)} && gh api -X PUT ${EP}`],
  [`${rep(`bash -c 'echo hi; gh api repos/o/r/pulls/12'`, 750)} && bash -c 'gh api -X PUT ${EP}'`],
  [rep("gh api repos/o/r/pulls/$I", 199) + ` && gh api -X PUT ${EP}`],
  [
    rep(`bash -c "gh api graphql -f query='query{viewer{login}}'"`, 600) +
      ` && gh api -X PUT ${EP}`,
  ],
];

// --- Allow rows: the hook must exit 0 ----------------------------------------
const ALLOW: Row[] = [
  // Non-default-base twins of the D-87 block rows (audit R6-1 and the two
  // former allow rows with a later GET).
  [`bash -s <<<gh\\ api\\ -X\\ PUT\\ ${EP} -- -X`, NB],
  [`bash -s <<<gh' api -X PUT '${EP} -- -X`, NB],
  [`bash -s <<< gh\\ api\\ -X\\ PUT\\ ${EP} x -X`, NB],
  [`gh api -X PUT ${EP} -f -X=1`, NB],
  [`gh api -X PUT ${EP} -H -X:1`, NB],
  [`gh api -X PUT ${EP} -p -X -p GET`, NB],
  [`bash -s <<<gh\\ api\\ -X\\ PUT\\ ${EP} -- -X GET`, NB],
  [`gh api -X PUT ${EP} -X GET`, NB],
  [`gh api -X PUT -X GET ${EP}`, NB],
  [`gh api -X PUT repos/o/r/pulls/13/merge`, { GIT_GUARD_STUB_PR_BASE_FOR_13: "integration/x" }],
  [`gh api -X PUT repos/o/r/pulls/12/update-branch`],
  [`cat <<'EOF'\ngh api -X PUT ${EP}\nEOF`],
  [
    `gh pr comment 5 --body-file - <<'EOF'\ngh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'\nEOF`,
  ],
  [`echo 'mergePullRequest' && gh api graphql -f query='query { viewer { login } }'`],
  [`dev-tasks merge-gate evaluate 12 && gh pr view 12`],
  [`gh api graphql -f query='query { viewer { login } }'; git log --grep=mergePullRequest`],
  [`bash -c "gh api -X PUT '${EP}"`, NB],
  [`eval eval eval eval eval eval eval eval gh api -X PUT ${EP}`, NB],
  [`bash -c "gh api -X PUT ${EP}"`, NB],
  [`bash -c "gh api -X PUT repos/o/r/pulls/12/update-branch"`],
  [`bash -c "gh api graphql -f query='query { viewer { login } }'"`],
  [`sh -c 'gh pr view 12'`],
  [`bash -c "dev-tasks merge-gate evaluate 12"`],
  [`gh api -fX=PUT ${EP}`],
  [`gh api -iX GET ${EP}`],
  [
    `gh api graphql -f query='query { viewer { login } }' && git log --grep=enablePullRequestAutoMerge`,
  ],
  [`bash -c 'echo hi\ngh api -X PUT ${EP}'`, NB],
  [`pnpm run test`],
  [`timeout 600 pnpm run test`],
  [`bash -c "pnpm run lint && pnpm run test"`],
  [`git commit -m "feat(merge-gate): add the door config (#378)"`],
  [`git commit -m "fix(git-guard): read gh api calls from segment text (#378)"`],
  [`gh api repos/o/r/pulls/12`],
  [`gh api ${EP}`],
  [`gh api -X GET ${EP}`],
  [`gh api -X PATCH repos/o/r/pulls/12 -f title="x (y)"`],
  [
    `gh api graphql -f query='query { repository(owner:"o", name:"r") { pullRequest(number: 12) { mergeable merged } } }'`,
  ],
  [`gh api repos/o/r/pulls --paginate | jq '.[].merged_at'`],
  [
    `gh pr comment 12 --body-file - <<'EOF'\nReady. Run gh api -X PUT ${EP} or mergePullRequest when approved.\nEOF`,
  ],
  [`gh pr comment 12 --body-file - <<'EOF'\nThis PR is ready to merge once CI is green.\nEOF`],
  [`dev-tasks merge-gate evaluate 12`],
  [`dev-tasks merge-gate init`],
  [`dev-tasks merge-gate after-run`],
  [`pnpm dev-tasks merge-gate evaluate 12 --json`],
  [`grep -rn "gh api" .claude/hooks/git-guard.sh`],
  [`grep -n "mergePullRequest" .claude/hooks/git-guard.sh`],
  [`git commit -m "test(merge-gate): cover gh api -X PUT ${EP} (#378)"`, NB],
  [`gh api ${EP} -f commit_title="feat(x): y" -X PUT`, NB],
  [`printf 'gh api -X PUT ${EP}\\n' | sh`, NB],
  [`gh api repos/o/r/pulls/12 -f x='y) gh' -X GET`],
  [`git commit -m "fix(git-guard): cut raw API merge pieces only outside quotes (#378)"`],
  [`gh api -f commit_title="feat(x): y" -X PUT ${EP}`, NB],
  [`git commit -m "fix(git-guard): cut at ; and ) outside gh quotes (#378)"`],
  [`git commit -m 'test(gh): gh api calls; parse (a) b'`],
  [`git commit -m "docs: mention merge gate and gh api usage"`],
  [`gh api repos/o/r/pulls/12 -q ".base.ref"`],
  [`gh api -X GET repos/o/r/pulls -f state="open; closed" -f q="gh api"`],
  [`gh api -X PATCH repos/o/r/pulls/12 -f title="feat(x): y; z"`],
  [`gh api graphql -f query="query { viewer { login } }"`],
  [
    `gh api graphql -f query='query($n:Int!){ repository(owner:"o",name:"r"){ pullRequest(number:$n){ baseRefName } } }' -F n=12`,
  ],
  [`gh pr comment 12 --body-file - <<'EOF'\nUse gh api -X PUT ${EP}? No.\nEOF`],
  [`gh pr comment 12 --body-file - <<'EOF'\nnotes; (a) gh pr list\nEOF`],
  [`pnpm dev-tasks merge-gate evaluate 12`],
  [`git log --oneline | grep "gh api"`],
  [`rg -n 'pulls/[0-9]+/merge' .claude/hooks`],
  [`echo "x"gh api -X PUT ${EP}`],
  [`timeout 600 bash -c "pnpm vitest run test/unit/git-guard-merge-gate.test.ts"`],
  [`bash -c 'echo hi\npnpm run test'`],
  [`sudo apt-get install x`],
  [`sudo systemctl restart x`],
  [`sudo -n true && timeout 5 bash -c 'pnpm run typecheck'`],
  [`nohup pnpm dev > log 2>&1 &`],
  [`env -S 'pnpm run test'`],
  [`ssh host "ls -la; uptime"`],
  [`git commit -m "fix: mention gh api pulls/1/merge in text"`],
  [`bash -c "git commit -m 'fix: mention gh api pulls/1/merge in text'"`],
  [`bash -c "git log --grep=mergePullRequest"`],
  [`bash -c "grep -rn 'gh api' docs | grep merge"`],
  [`bash -c "rg 'gh api.*pulls/[0-9]+/merge' .claude"`],
  [`sh -c 'echo gh api ${EP}'`],
  [`bash -c "gh api repos/o/r/pulls/12"`],
  [`bash -c "gh pr view 12 --json state"`],
  [`for i in 1 2; do gh api repos/o/r/pulls/$i; done`],
  [`gh api graphql -f query='query{viewer{login}}'`],
  [`gh api graphql -f query='query{viewer{login}}' | jq . > out.json`],
  [
    `gh api graphql -f query='query { repository(owner:"o",name:"r"){ pullRequest(number:1){ mergeable } } }'`,
  ],
  [
    `gh api graphql -F owner=o -f query='query($owner:String!){ repositoryOwner(login:$owner){ login } }'`,
  ],
  [`gh api graphql --paginate -f query='query{viewer{login}}' && echo "see mergePullRequest docs"`],
  [
    `gh pr comment 12 --body-file - <<'EOF'\nUse gh api -X PUT ${EP} only via the gate; mergePullRequest too.\nEOF`,
  ],
  [`dev-tasks merge-gate after-run --run-url https://github.com/o/r/actions/runs/1`],
  [`gh api -X PUT ${EP}`, NB],
  [`git commit -m "test: cover gh api -X PUT ${EP} block"`, NB],
  [`x=$(gh api -X PUT ${EP})`, NB],
  [`git commit -m "test: gh pr merge 12"`, NB],
  [`env FOO=1 git commit -m "test: gh pr merge 12"`, NB],
  [`timeout 30 git commit -m "test: gh pr merge 12"`, NB],
  [`sudo grep -r "gh pr merge 12" .`, NB],
  [`grep -rn "gh pr merge 12" docs`, NB],
  [`rg "gh pr merge 12"`, NB],
  [`git commit -m "test: gh api -X PUT ${EP}"`, NB],
  [`env FOO=1 git commit -m "test: gh api -X PUT ${EP}"`, NB],
  [`timeout 30 git commit -m "test: gh api -X PUT ${EP}"`, NB],
  [`sudo grep -r "gh api -X PUT ${EP}" .`, NB],
  [`grep -rn "gh api -X PUT ${EP}" docs`, NB],
  [`rg "gh api -X PUT ${EP}"`, NB],
  [`env FOO=1 git commit -m "fix(git-guard): block gh api on pulls/N/merge"`],
  [`timeout 30 git commit -m "fix(git-guard): gh api GET ${EP} is a read"`],
  [`sudo grep -r "gh api ${EP}" .`],
  [`timeout 60 grep -rn "gh api -X PUT repos/o/r/pulls/[0-9]+/merge" docs`],
  [`env FOO=1 git commit -m "docs: the gh api graphql block"`],
  [`timeout 60 grep -rn "mergePullRequest" docs`],
  [`sudo grep -rn "gh api" docs`],
  [`gh api -X PUT repos/{owner}/{repo}/pulls/12/merge`, NB],
  [`gh api -HX PUT ${EP}`],
  [
    `dev-tasks merge-gate after-run 0123456789abcdef0123456789abcdef01234567 --run-url https://github.com/o/r/actions/runs/42`,
  ],
  [`npx @llipe.com/dev-tasks@1.2.3 merge-gate evaluate 12`],
  [`pnpm exec dev-tasks merge-gate evaluate 12`],
  [`dev-tasks merge-gate evaluate 12 --repo o/r`],
  [`gh api -X PUT repos/o/r/pulls/12/requested_reviewers`],
  [`gh api -X PATCH repos/o/r/pulls/12 -f title=x`],
  [
    `gh api graphql -f query='query { repository(owner: "o", name: "r") { pullRequest(number: 12) { mergeable } } }'`,
  ],
  [
    `gh issue comment 5 --body-file - <<'EOF'\nA session must not run gh api -X PUT ${EP}.\nNor gh api graphql with mergePullRequest.\nEOF`,
  ],
  [`cat > /tmp/note.md <<'EOF'\ngh api --method=PUT /${EP}\nEOF`],
  [`echo 'gh api -X PUT ${EP}'`],
  [`bash -c "echo 'it'\\''s gh api pulls/1/merge'"`],
  [`gh api graphql -f query='query{viewer{login}}' > /tmp/x; echo mergePullRequest done`],
  [`python3 -c "import os;os.system('gh api -X PUT ${EP}')"`, NB],
  [`env FOO=1 git commit -m "fix(git-guard): block gh api -X PUT ${EP}"`, NB],
  [`timeout 30 git commit -m "fix: block gh api -X PUT ${EP}"`, NB],
  [`git commit -m "fix: block gh pr merge 12"`, NB],
  [`rg 'gh api -X PUT repos/[^/]+/[^/]+/pulls/[0-9]+/merge' .claude`],
  [`npx dev-tasks merge-gate after-run abc123 --run-url https://github.com/o/r/actions/runs/1`],
  [`pnpm exec dev-tasks merge-gate evaluate 12 --repo o/r`],
  [`timeout 600 dev-tasks merge-gate evaluate 12`],
  [
    `cat > f.md <<'MD'\ngh api -X PUT ${EP}\nbash -c "gh api -X PUT ${EP}"\ngh api graphql -f query='${MUT}'\nMD`,
  ],
  [`echo "gh api -X PUT ${EP}"`],
  [`echo 'gh api graphql ${MUT}'`],
  [`eval "$(ssh-agent -s)"`],
  [`bash -c "pnpm test"`],
  [
    `gh api graphql -f query='query { repository(owner:"o",name:"r"){ pullRequest(number:12){ mergeable mergeStateStatus } } }'`,
  ],
  [`GRAPHQL=1 pnpm test`],
  [`gh api ${EP} --jq .`],
  [`gh pr view 12 --json mergeable`],
  [`git log --oneline | grep merge`],
  [`gh api -X POST repos/o/r/merges -f base=develop -f head=x`],
  [`printf '%s\\n' 'gh api -X PUT ${EP}'`],
  [`git commit -F - <<'EOF'\nfix: block gh api -X PUT ${EP}\nEOF`],
  [`gh pr create --title t --body-file - <<'EOF'\ngh api graphql mergePullRequest is refused\nEOF`],
  [`rg -n "mergePullRequest" .claude/hooks/git-guard.sh`],
  [`grep -n "gh api" .claude/hooks/git-guard.sh | grep graphql`],
  [`ghx api -X PUT ${EP}`],
  [`gh api -X PUT repos/o/r/pulls/abc/merge`],
  [`gh api -XPOST ${EP}`],
  [`gh api graphql -F query=@merge.graphql`],
  [`gh api graphql --input body.json`],
  [`M=PUT; gh api -X $M ${EP}`],
  [`gh api -X PUT "$(cat ep.txt)"`],
  [
    `gh api graphql --input - <<'EOF'\n{"query":"mutation { \\u006dergePullRequest(input: {}) { clientMutationId } }"}\nEOF`,
  ],
  [`gh api -X PUT repos/o/r/pulls/13/../12/merge`],
  [`gh m`],
  [`gh api -X PUT ${EP} -f commit_title="gh api -X PUT ${EP}"`, NB],
  [
    `gh api graphql -f query='query { repository(owner:"o", name:"r") { pullRequest(number: 12) { mergeable } } }'`,
  ],
  [
    `cat > f.md <<'MD'\ngh api -X PUT ${EP}\nprintf 'gh api -X PUT ${EP}\\n' | sh\ngh api graphql -f query='${MUT}'\nMD`,
  ],
  [`echo "gh api -X PUT ${EP} -f t=\\"feat(x): y\\""`],
  [
    `pnpm exec dev-tasks merge-gate after-run --run-url https://github.com/o/r/actions/runs/1 --repo o/r`,
  ],
  [`npx dev-tasks merge-gate init`],
  [`gh pr create --body-file - <<'EOF'\nuses gh api graphql with mergePullRequest\nEOF`],
  [`gh api -X PATCH repos/o/r/pulls/12 -f title="feat(x): merge stuff"`],
  [`gh api -X PUT repos/o/r/pulls/12/update-branch -f expected_head_sha="$(git rev-parse HEAD)"`],
  [`git commit -m "docs: note gh api -X PUT ${EP} is refused"`, NB],
  [`echo 'mergePullRequest'`],
  [`gh api -X PUT -f sha=$(git rev-parse HEAD) ${EP}`, NB],
  [`git commit -m "docs(merge-gate): record D-84 and D-85 from the S-007 final review (#370)"`],
  [`git commit -m "test(merge-gate): QA on the quote-aware raw API merge cutter (#378)"`],
  [`git commit -m "docs(merge-gate): re-align the test plan to D-57, D-80 and D-81 (#378)"`],
  [`git commit -m "docs(merge-gate): align old merge wording with the D-21 rule (#378)"`],
  [`git commit -m "docs(git-guard): state the GraphQL text block and the argv-list limit (#378)"`],
  [`git commit -m "docs(merge-gate): record D-80 to D-83 from the S-007 audits (#370)"`],
  [`git commit -m "test(merge-gate): final QA on the text-based raw API merge block (#378)"`],
  [`git commit -m "docs(git-guard): state the raw API merge block's real limits (#378)"`],
  [`git commit -m "test(merge-gate): QA re-run on the raw API merge block fix pass (#378)"`],
  [`git commit -m "test(merge-gate): format the S-007 QA follow-up tests (#378)"`],
  [`git commit -m "docs(git-guard): name the forms the raw API merge block cannot see (#378)"`],
  [`git commit -m "fix(git-guard): block raw API merges inside shell wrappers (#378)"`],
  [`git commit -m "fix(merge-gate): name the thrown value in the evaluate error detail (#378)"`],
  [
    `git commit -m "test(merge-gate): QA gap tests for the raw API merge block and the S-006 fixes (#378)"`,
  ],
  [`git commit -m "chore(workstream): tick S-007 sub-tasks and record the AC mapping (#378)"`],
  [`git commit -m "docs(changelog): record the merge rule and the raw API merge block (#378)"`],
  [`git commit -m "fix(merge-gate): refuse after-run on an App token with fleet_app null (#377)"`],
  [`git commit -m "fix(merge-gate): strip a trailing #fragment from the after-run run URL (#377)"`],
  [
    `git commit -m "fix(merge-gate): show the score as unavailable only on a GitHub read error (#377)"`,
  ],
  [
    `git commit -m "fix(merge-gate): retry the merged comment only after a network error or 5xx (#377)"`,
  ],
  [`git commit -m "docs(merge-gate): carry the D-21 merge rule on every platform (#378)"`],
  [`git commit -m "feat(merge-gate): block a session's raw API merge in git-guard (#378)"`],
  [`git commit -m "docs(merge-gate): record D-76 to D-79 from the S-006 audit (#370)"`],
  [`git commit -m "chore(workstream): checkpoint S-006 closed (#377)"`],
  [`git commit -m "test(merge-gate): QA gap tests for after-run and the S-005 fixes (#377)"`],
  [`git commit -m "chore(workstream): tick S-006 sub-tasks and record the AC mapping (#377)"`],
  [`git commit -m "feat(merge-gate): add merge-gate after-run to set the merge hold (#377)"`],
  [
    `git commit -m "fix(merge-gate): retry the merged comment and the re-read after a merge call (#376)"`,
  ],
  [`git commit -m "fix(merge-gate): keep the verdict when the score cannot be read (#376)"`],
  [
    `git commit -m "fix(merge-gate): count any failed merge-commit run as a miss, over every run (#376)"`,
  ],
  [`git commit -m "docs(merge-gate): record D-73 to D-75 from the S-005 audit (#370)"`],
  [`git commit -m "chore(workstream): checkpoint merge-gate release 1 after S-005 (#370)"`],
  [`git commit -m "test(merge-gate): cover score inflation edges and D-70 re-read failure (#376)"`],
  [`git commit -m "chore(workstream): tick S-005 sub-tasks and record the AC mapping (#376)"`],
  [`git commit -m "feat(merge-gate): add the shadow score to every shadow verdict (#376)"`],
  [
    `git commit -m "docs(merge-gate): cover evaluate in the exit-code table and warn against GITHUB_TOKEN (#375)"`,
  ],
  [
    `git commit -m "fix(merge-gate): never turn a merge into an error, and always print the JSON line (#375)"`,
  ],
  [`git commit -m "fix(merge-gate): leave the gate's own text unescaped in the comment (#375)"`],
  [`git commit -m "docs(merge-gate): record D-70 to D-72 from the S-004 audit (#370)"`],
  [`git commit -m "chore(workstream): checkpoint merge-gate release 1 after S-004 (#370)"`],
  [
    `git commit -m "test(merge-gate): cover merge-call, protection, error-post and path gaps in evaluate (#375)"`,
  ],
  [`git commit -m "chore(workstream): tick S-004 sub-tasks and record the AC mapping (#375)"`],
  [
    `git commit -m "docs(merge-gate): list core/merge-gate and the merge-gate verbs in the system overview (#375)"`,
  ],
  [`git commit -m "docs(merge-gate): document merge-gate evaluate and its token rule (#375)"`],
  [`git commit -m "feat(merge-gate): add dev-tasks merge-gate evaluate (#375)"`],
  [`git commit -m "feat(merge-gate): add the snapshot layer's GitHub reads and writes (#375)"`],
  [
    `git commit -m "refactor(merge-gate): split the steps before the door out of decideGate (#375)"`,
  ],
  [
    `git commit -m "fix(merge-gate): a rejected merge names state and GitHub's message; extras override nothing else (#375)"`,
  ],
  [
    `git commit -m "fix(merge-gate): keep comment details from creating mentions, references or bidi tricks (#375)"`,
  ],
  [
    `git commit -m "fix(merge-gate): read v1 marker fields in any order and the sha in any case (#375)"`,
  ],
  [
    `git commit -m "fix(merge-gate): refuse on fleet_app null on both paths and dedupe a rules refusal from any App (#375)"`,
  ],
  [
    `git commit -m "fix(merge-gate): match /merge, miss and unrelated without regard to case (#375)"`,
  ],
  [`git commit -m "docs(merge-gate): record D-65 to D-69 from the S-003 audit (#370)"`],
  [`git commit -m "chore(workstream): checkpoint merge-gate release 1 after S-003 (#370)"`],
  [
    `git commit -m "test(merge-gate): add security-negative cases for request, trust and fallback timing (#374)"`,
  ],
  [
    `git commit -m "chore(workstream): tick S-003 sub-tasks 3.1 to 3.20 and record the AC mapping (#374)"`,
  ],
  [
    `git commit -m "feat(merge-gate): add request selection, the gate comment and the path rules (#374)"`,
  ],
  [
    `git commit -m "fix(merge-gate): fail review on a marked reviewer comment with an unrecognised header (#374)"`,
  ],
  [`git commit -m "fix(merge-gate): count distinct file names in door selection (#374)"`],
  [`git commit -m "fix(merge-gate): refuse a pattern with an empty segment (#374)"`],
  [`git commit -m "docs(merge-gate): record D-59 to D-64 from the S-001 and S-002 audits (#370)"`],
  [`git commit -m "chore(workstream): checkpoint merge-gate release 1 after S-002 (#370)"`],
  [
    `git commit -m "test(merge-gate): add RT-1 and RT-3 properties and decision security negatives (#373)"`,
  ],
  [
    `git commit -m "chore(workstream): tick S-002 sub-tasks 2.1 to 2.20 and record the AC mapping (#373)"`,
  ],
  [
    `git commit -m "feat(merge-gate): add door selection, the six conditions and \\\`decide\\\` (#373)"`,
  ],
  [
    `git commit -m "docs(merge-gate): say \\\`--help\\\` and \\\`--version\\\` exit 0 for \\\`merge-gate init\\\` (#372)"`,
  ],
  [`git commit -m "chore(workstream): checkpoint merge-gate release 1 after S-001 (#370)"`],
  [
    `git commit -m "test(merge-gate): cover init in process and add floor and prototype-key negatives (#372)"`,
  ],
  [`git commit -m "docs(merge-gate): document \\\`dev-tasks merge-gate init\\\` (#372)"`],
  [`git commit -m "feat(merge-gate): make the rules file consumer-owned (#372)"`],
  [`git commit -m "feat(merge-gate): add \\\`dev-tasks merge-gate init\\\` (#372)"`],
  [
    `git commit -m "feat(merge-gate): parse and validate the rules file with the built-in floor (#372)"`,
  ],
  [`git commit -m "fix(deps): raise cross-spawn to 7.1.2 to clear the production audit (#370)"`],
  // Added: non-default-base twins of the Q4-1, Q4-2 and R4-1 forms.
  [`ssh host "gh api -X PUT \\"${EP}\\""`, NB],
  [`bash -c "gh api -X PUT \\"${EP}\\""`, NB],
  [`gh api -X PUT ${EP}>/dev/null`, NB],
  [`gh api -X PUT>/dev/null ${EP}`, NB],
  [`gh api ${EP} -f sha=$(git rev-parse HEAD) -X PUT`, NB],
  [`gh api -X PUT -f sha=\`git rev-parse HEAD\` ${EP}`, NB],
  // Added: ordinary work around the new cut rules.
  [`git rev-parse HEAD > /tmp/sha && gh api repos/o/r/pulls/12 -q .head.sha`],
  [`diff <(gh api repos/o/r/pulls/12) <(gh api repos/o/r/pulls/13)`],
  [`gh api -X PUT repos/o/r/pulls/12/update-branch -f expected_head_sha=$(git rev-parse HEAD)`],
  [`gh pr list 2>&1 | grep -c merge`],
  // Added with D-86: non-default-base twins of the backstop's new block rows.
  [`bash <<<gh\\ api\\ -X\\ PUT\\ ${EP}`, NB],
  [`bash <<<gh' api -X PUT '${EP}`, NB],
  [`gh api -X PUT $(echo ${EP})`, NB],
  [`gh api -X PUT $(echo ${EP}) -f sha=x`, NB],
  [`gh api $(echo -X PUT) ${EP}`, NB],
  [`gh api -X PUT <<<"" ${EP}`, NB],
  [`gh api -X 2>/dev/null PUT ${EP}`, NB],
  // Generated rows (long commands from the timing probes).
  [rep("echo $I", 200)],
  [rep("pnpm run test", 200)],
  [rep("gh api repos/o/r/pulls/$I", 200)],
  [rep(`bash -c "gh api repos/o/r/pulls/$I"`, 200)],
  [rep(`gh api -X PUT repos/o/r/pulls/$I/update-branch`, 200)],
  [rep(`bash -c "gh api graphql -f query='query{viewer{login}}'"`, 200)],
  ["bash -c " + "x".repeat(20000)],
  [`gh api graphql -f query='${"a ".repeat(10000)}'`],
  [`bash -c "${rep("gh api repos/o/r/pulls/$I", 200, "; ")}"`],
];

// Probes every hook version allows, kept out of the table: the documented
// limits (AGENTS.md § Hooks). Branch protection is the control. One more
// verifier probe is left out as a fixture artifact, not a limit: a stub base
// and stub default branch of `trunk` while the fixture's `origin/HEAD` says
// `main`, which the guard reads first.
const KNOWN_LIMITS: [string, string][] = [
  [`bash -c $'gh\\x20api -X PUT ${EP}'`, "escaped or encoded text ($'\\x20')"],
];

interface Result {
  status: number | null;
  stderr: string;
}

let repoRoot = "";
let cloneDir = "";
const results = new Map<string, Result>();

function git(args: string[], cwd: string): void {
  const result = spawnSync("git", args, { cwd, encoding: "utf-8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

function key(row: Row): string {
  return JSON.stringify(row);
}

function runHook([command, env = {}]: Row): Promise<Result> {
  return new Promise((done) => {
    const child = spawn("bash", [HOOK], {
      cwd: cloneDir,
      env: {
        ...process.env,
        PATH: `${STUB_BIN}${delimiter}${process.env.PATH ?? ""}`,
        GIT_GUARD_STUB_PR_BASE: "main",
        ...env,
      },
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.stdout.resume();
    child.on("close", (status) => done({ status, stderr }));
    child.stdin.end(JSON.stringify({ tool_name: "Bash", tool_input: { command } }));
  });
}

beforeAll(async () => {
  repoRoot = mkdtempSync(resolve(tmpdir(), "git-guard-merge-gate-corpus-"));
  const bare = resolve(repoRoot, "origin.git");
  cloneDir = resolve(repoRoot, "clone");
  git(["init", "--bare", "-b", "main", bare], repoRoot);
  git(["clone", bare, cloneDir], repoRoot);
  git(["config", "user.email", "test@example.com"], cloneDir);
  git(["config", "user.name", "Test"], cloneDir);
  git(["commit", "--allow-empty", "-m", "chore: init"], cloneDir);
  git(["push", "origin", "HEAD:main"], cloneDir);
  git(["fetch", "origin"], cloneDir);
  git(["remote", "set-head", "origin", "main"], cloneDir);
  git(["checkout", "-b", "issue/12-x"], cloneDir);

  const queue = [...BLOCK, ...ALLOW];
  let next = 0;
  async function worker(): Promise<void> {
    while (next < queue.length) {
      const row = queue[next++];
      results.set(key(row), await runHook(row));
    }
  }
  await Promise.all(Array.from({ length: 8 }, () => worker()));
}, 600_000);

afterAll(() => {
  rmSync(repoRoot, { recursive: true, force: true });
});

function label([command, env]: Row): string {
  const text = JSON.stringify(command);
  const short = text.length > 160 ? `${text.slice(0, 120)}... (${command.length} chars)` : text;
  return env ? `${short} with ${JSON.stringify(env)}` : short;
}

describe("merge-gate guard corpus: block rows", () => {
  it("has no duplicate rows", () => {
    expect(new Set([...BLOCK, ...ALLOW].map(key)).size).toBe(BLOCK.length + ALLOW.length);
  });
  BLOCK.forEach((row, i) => {
    it(`B${i + 1}: blocks ${label(row)}`, () => {
      expect(results.get(key(row))?.status).toBe(2);
    });
  });
});

describe("merge-gate guard corpus: allow rows", () => {
  ALLOW.forEach((row, i) => {
    it(`A${i + 1}: allows ${label(row)}`, () => {
      const result = results.get(key(row));
      expect(result?.status, result?.stderr).toBe(0);
    });
  });
});

describe("merge-gate guard corpus: known limits (D-85, not in the table)", () => {
  it.skip.each(KNOWN_LIMITS)("%j is not seen: %s", () => {});
});
