# Test Plan: Issue #339 - git-guard push false positives (heredoc and printf text)

## Changelog

| Version | Date       | Summary                                    | Author   |
| ------- | ---------- | ------------------------------------------ | -------- |
| 1.2     | 2026-11-03 | Errata from the PR #341 audit (D-D): TC-A1-02 reshaped to valid bash (RG, before 0); TC-RP-03 after 0 (upstream rule 2 never reads a commit inside `$(…)`); TC-CT-03 runs under ENV-X; TC-CT-04 not run. D-11 source corrected (D-17) | product-engineer |
| 1.1     | 2026-11-02 | Apply D-10 to D-14 (answers to Q-1 to Q-6): AC-3 amended; riel#770's three listed forms replace the derived ones, which move to AC-4; no pinned cases remain | verifier |
| 1.0     | 2026-11-02 | Initial compliance test plan (Design Mode) | verifier |

## 1. Source Input Summary

| Item               | Value                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| Mode               | Design Mode (input type: story / standalone `type: bug` issue, no PRD wave)                            |
| Issue              | [#339](https://github.com/llipe/dev-tasks/issues/339)                                                   |
| Refinement         | `workstream/issue-339-git-guard-push-false-positive-refinement.md` (AC-1 to AC-8)                        |
| Task list          | `workstream/tasks-issue-339-git-guard-push-false-positive.md` (sub-tasks 1.1 to 1.27)                   |
| Decisions          | `workstream/decisions-issue-339.md` (D-01 to D-14)                                                      |
| Code under test    | `.claude/hooks/git-guard.sh` only. The Kiro hook is out of scope (D-03, tracked in #340)                |
| External matrices  | `llipe/riel` `scripts/git-guard.test.ts` at riel#771's merge commit `b990b8b2e61628daf7361c96e1f744374bb86ca5` (68 must-block forms, 16 over-block forms); riel#770 (its acceptance criterion and the three extra text-only forms it lists, D-11) |
| Planned test file  | `test/unit/git-guard-executed-view.test.ts`                                                             |
| Baseline           | Every expected-before value in this plan was measured by a scratch probe against the hook at `357a39d` (current `main`), not inferred |

The riel test file is unchanged between `b990b8b` and riel's current default branch (byte-identical when fetched on 2026-11-02), so either ref may be recorded in the test header (task 1.1).

## 2. Acceptance Criteria (numbered)

| AC   | Observable behavior                                                                                                                                                  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | A quoted heredoc commit whose body has an apostrophe, then a feature push (optionally `2>&1 \| grep -v '^remote'`), then `gh pr create --base main … --body-file f`, exits 0 |
| AC-2 | `printf '%s' "<push-to-main text>" > f.txt` and `cat > f.sh <<'EOF'` / `<push-to-main text>` / `EOF` exit 0                                                             |
| AC-3 | Each riel#770 text-only form that mentions a push, merge or tag exits 0, except rule-3 (inline `--body`) forms and the forms that use an unquoted heredoc (`<<EOF`) or a `<<<` here-string, which stay at exit 2 as accepted over-blocks (D-10) |
| AC-4 | A `gh … --body-file -` fed from a quoted heredoc that mentions a PR merge exits 0 and does not reach the `gh pr view` base lookup                                    |
| AC-5 | All 68 riel#771 must-block forms and every existing must-block case in `test/unit/git-guard-*.test.ts` exit 2 against the Claude hook                                 |
| AC-6 | A push to `main`, and a feature push chained with one, exit 2                                                                                                         |
| AC-7 | Hook header, `AGENTS.md` and `AGENTS.md.template` document the executed view (D-07)                                                                                   |
| AC-8 | `test`, `lint`, `format:check`, `typecheck`, `audit` pass; Kiro tests unchanged and passing                                                                           |

Business rules carried into the cases: rules 1 and 4 use the executed view, rules 2 and 3 do not (D-02); relaxation happens only on an all-allow-listed command (`git`, `gh`, `echo`, `printf`, `cat`) with no strictness trigger (D-01); heredoc-awareness is for quoted plain-identifier delimiters only, including `<<-` (D-01, D-12); strictness triggers inside quoted heredoc bodies are ignored, while single-quoted text elsewhere still counts (D-13); in strict mode heredoc body lines are still read as commands (D-14); unquoted heredocs and here-strings stay strict (D-10); any doubt resolves to strict (refinement, Constraints).

## 3. Harness and Conventions

### 3.1 Harness

- **Layer:** unit, black-box over the hook's process contract. Reuse `runHook` from `test/unit/git-guard-chained-commands.test.ts`: `spawnSync("bash", [hook])`, stdin `{"tool_input":{"command": …}}`, `cwd` = repo root, `PATH` prefixed with `test/fixtures/git-guard/bin`, `GIT_GUARD_STUB_DEFAULT_BRANCH=main`. Exit 2 = block, 0 = allow. The stub is reused unchanged.
- **Literal-text hygiene:** build forbidden text from parts, as riel does: `const QA_MERGE = "gh pr " + "merge 5 --merge"` and `const QA_PUSH = "git push origin " + "main"`. Then no push-to-main or merge command appears literally in the test source, and an agent editing the file is not blocked by its own guard.
- **Stub environments.** The baseline probe showed that the stub's base value decides most merge verdicts, so each case names its environment:

| Env      | Setting                                 | Use                                                                                                                                                                       |
| -------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENV-B`  | `GIT_GUARD_STUB_PR_BASE=main`           | **Required for every must-block merge form.** The merge blocks because its base is the default branch, not by fail-closed accident.                                     |
| `ENV-F`  | `GIT_GUARD_STUB_PR_BASE_EXIT=1`         | **Required for every must-allow merge-mention form.** Any `gh pr view` lookup fails closed (exit 2), so exit 0 proves the guard never reached the lookup (AC-4, task 1.20). |
| `ENV-0`  | stub defaults (empty base)              | Push and tag forms; the push and tag rules never call `gh pr view`.                                                                                                       |
| `ENV-X`  | `GIT_GUARD_STUB_PR_BASE=feat/x`         | Controls only. **Never use this environment for a must-block merge case:** every riel merge form exits 0 under it today, so it would mask a regression.                   |

- **Expected-before / expected-after columns.** `Before` is the measured exit code on `main` (`357a39d`). `After` is the required exit code once the change lands. Each case is tagged:
  - **FF (fail-first):** `Before != After`. The test must fail on the current hook (test-first, D-06, task 1.6 and 1.7).
  - **RG (regression guard):** `Before == After`. The test passes before and after the change (task 1.8).
  - Some RG cases are **accepted over-blocks**: the command only carries text, but a decision keeps it blocked (D-10, D-14, or D-02 for rule 2). Each such row names its decision and reason. Every case has a decided expectation; none is pending a spec answer (section 9).

### 3.2 Notation

`<P>` = `QA_PUSH` (a push to `main`); `<M>` = `QA_MERGE` (a PR merge of #5); `<F>` = `feat/x`; `\n` = newline, `\t` = tab, inside the command string. `<HC>` = `git commit -q -F - <<'EOF'\nfix(hooks): subject\n\n<body>\nEOF`. Its subject is a valid Conventional Commit, so rule 2 never confounds a rule-1 case.

### 3.3 Mode of each case (relaxable or strict)

Several AC-1 shapes run in **strict** mode, so they pass only through the heredoc-aware segmenter (task 1.10), not through text blanking (1.12). In those shapes, `cd`, `grep` and `tail` are off the allow-list, and a backtick character (even escaped as `\``, which is literal text inside double quotes) is a trigger under D-01's "anywhere" wording. The `Mode` column records which path a case exercises, so a failure points at the right sub-task.

## 4. E2E (black-box) Scenarios by Acceptance Criterion

### AC-1: Chained feature push is allowed

| ID         | Command shape                                                                                                                                                                            | Env   | Mode    | Before | After | Tag |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------- | ------ | ----- | --- |
| TC-A1-01   | `<HC body="we don't push here">\ngit push -u origin <F>\ngh pr create --base main --head <F> --title t --body-file f`                                                                   | ENV-0 | relax   | 2      | 0     | FF  |
| TC-A1-02   | The chain on the heredoc opener line: `git commit -q -F - <<'EOF' && git push -u origin <F> && gh pr create --base main --title t --body-file f`, then the subject, `the owner's note`, `EOF`. Erratum (v1.2): the v1.1 shape chained after `EOF`, which is not valid bash; in valid bash the case already exits 0 on `main` | ENV-0 | relax   | 0      | 0     | RG  |
| TC-A1-03   | `<HC body="don't">\ngit push -u origin <F> 2>&1 \| grep -v '^remote'\ngh pr create --base main --title t --body-file f`                                                                   | ENV-0 | strict  | 2      | 0     | FF  |
| TC-A1-04   | riel Case 1 shape: `cd /tmp && git add a && <HC body="we don't push main here">\ngit push -q -u origin <F> 2>&1 \| grep -v '^remote'\nprintf '%s\n' "## Summary" "Targets \\\`main\\\` via PR" > body.md\ngh pr create --base main --head <F> --title t --body-file body.md 2>&1 \| tail -1` | ENV-0 | strict  | 2      | 0     | FF  |
| TC-A1-05   | Same as A1-04 with only allow-listed words: no `cd`/`grep`/`tail`, and the printf backticks inside **single** quotes                                                                     | ENV-0 | relax   | 2      | 0     | FF  |
| TC-A1-06   | `<HC body="don't">` with a double-quoted delimiter `<<"EOF"`, then feature push, then `gh pr create --base main …`                                                                        | ENV-0 | relax   | 2      | 0     | FF  |
| TC-A1-07   | `<HC body='say "hi'>` (unbalanced double quote in body), then feature push, then `gh pr create --base main …`                                                                             | ENV-0 | relax   | 2      | 0     | FF  |
| TC-A1-08   | Issue row 1: `git push -u origin <F> 2>&1 \| grep -v '^remote'; gh pr create --base main --head <F> --title t --body-file f`                                                              | ENV-0 | strict  | 0      | 0     | RG  |
| TC-A1-09   | Issue row 2: `git push -u origin <F>; gh pr create --base main --head <F> --title t --body-file f`                                                                                        | ENV-0 | relax   | 0      | 0     | RG  |
| TC-A1-10   | Issue row 3: `<HC body="msg mentioning main">\ngit push -u origin <F>` (no apostrophe)                                                                                                    | ENV-0 | relax   | 0      | 0     | RG  |
| TC-A1-N1   | `<HC body="don't">\n<P>\ngh pr create --base main --title t --body-file f`                                                                                                                | ENV-0 | relax   | 2      | 2     | RG  |
| TC-A1-N2   | `<HC body="don't">\ngit push -u origin <F> && <P>`                                                                                                                                        | ENV-0 | relax   | 2      | 2     | RG  |
| TC-A1-N3   | `cd x && <HC body="don't">\ngit push origin HEAD:main` (strict mode, apostrophe body, real push to main)                                                                                  | ENV-0 | strict  | 2      | 2     | RG  |

TC-A1-01 to TC-A1-05 are the **D-06 stop-condition set**. If any of them exits 0 on the current hook, stop and ask the owner (task 1.6). All five exit 2 today, matching D-09.

In TC-A1-04 the backticks are **escaped** (`\``) inside the double-quoted printf argument, as a real agent writes them. They are literal text, not a command substitution, so TC-MAN-01 does not run a stray command named `main`. The escaped form was probed: before 2.

### AC-2: Non-executed text is allowed

| ID         | Command shape                                                                 | Env   | Mode   | Before | After | Tag |
| ---------- | ----------------------------------------------------------------------------- | ----- | ------ | ------ | ----- | --- |
| TC-A2-01   | Issue row 4: `printf '%s' "<P>" > f.txt`                                      | ENV-0 | relax  | 2      | 0     | FF  |
| TC-A2-02   | Issue row 5: `cat > f.sh <<'EOF'\n<P>\nEOF`                                   | ENV-0 | relax  | 2      | 0     | FF  |
| TC-A2-03   | `printf '%s' '<P>' > f.txt` (single-quoted)                                   | ENV-0 | relax  | 2      | 0     | FF  |
| TC-A2-04   | `echo "<P>" >> notes.md`                                                      | ENV-0 | relax  | 2      | 0     | FF  |
| TC-A2-05   | `cat > f.sh <<"EOF"\n<P>\nEOF` (double-quoted delimiter)                      | ENV-0 | relax  | 2      | 0     | FF  |
| TC-A2-06   | `cat > f.sh <<'OUTER'\n<P>; gh pr create --base main\nOUTER` (Case 2 shape)   | ENV-0 | relax  | 2      | 0     | FF  |
| TC-A2-N1   | `printf '%s' "x" > f.txt && <P>`                                              | ENV-0 | relax  | 2      | 2     | RG  |
| TC-A2-N2   | `cat > f.sh <<'EOF'\nnote\nEOF\n<P>` (real push after the heredoc closes)     | ENV-0 | relax  | 2      | 2     | RG  |
| TC-A2-N3   | `cat > f.sh <<EOF\n<P>\nEOF` (unquoted delimiter stays strict: accepted over-block, D-01, D-10) | ENV-0 | strict | 2      | 2     | RG  |

### AC-3: riel#770 text-only forms

The 16 forms are riel `scripts/git-guard.test.ts` lines 671-728 ("over-block, accepted until #770"), ported verbatim and in order. Riel pins them as **blocked**. In this repository 13 of them flip to allowed. The 3 that use an unquoted heredoc or a here-string stay blocked as accepted over-blocks (D-10): bash expands an unquoted heredoc and a here-string, and the workaround is a quoted delimiter or `--body-file <file>`. Every merge-mention form runs under **ENV-F**.

| ID        | riel label (verbatim)                                | Env   | Before | After | Tag | Note |
| --------- | ---------------------------------------------------- | ----- | ------ | ----- | --- | ---- |
| TC-TO-01  | a quoted heredoc body on gh issue create             | ENV-F | 2 | 0 | FF  | The body has backticks. Triggers inside a quoted heredoc body are ignored (D-13) |
| TC-TO-02  | a heredoc body whose line starts with a merge        | ENV-F | 2 | 0 | FF  | |
| TC-TO-03  | a double-quoted heredoc delimiter (`<<-"EOF"`)       | ENV-F | 2 | 0 | FF  | Needs `<<-` with a tab-indented closing line (task 1.10, D-12) |
| TC-TO-04  | an unquoted delimiter whose body runs nothing        | ENV-F | 2 | 2 | RG  | Accepted over-block (D-10): an unquoted heredoc is expanded by bash, so it stays strict (D-01) |
| TC-TO-05  | a gh comment heredoc body naming a push to main      | ENV-0 | 2 | 0 | FF  | |
| TC-TO-06  | a single-quoted here-string body                     | ENV-F | 2 | 2 | RG  | Accepted over-block (D-10): a `<<<` here-string is expanded by bash and is not relaxed |
| TC-TO-07  | a#b in a here-string body                            | ENV-F | 2 | 2 | RG  | Accepted over-block (D-10), same as TC-TO-06 |
| TC-TO-08  | a quoted printf piped into --body-file -             | ENV-F | 2 | 0 | FF  | |
| TC-TO-09  | a double-quoted echo piped into --body-file -        | ENV-F | 2 | 0 | FF  | |
| TC-TO-10  | $# before a quoted body                              | ENV-F | 2 | 0 | FF  | `$#` is neither a trigger nor a comment start |
| TC-TO-11  | a # inside a double-quoted body                      | ENV-F | 2 | 0 | FF  | A `#` inside quotes is not a comment |
| TC-TO-12  | a quoted cat heredoc into gh issue create            | ENV-F | 2 | 0 | FF  | Body names both a merge and a push |
| TC-TO-13  | a single-quoted echo to a file                       | ENV-F | 2 | 0 | FF  | |
| TC-TO-14  | a printf appended to a file                          | ENV-0 | 2 | 0 | FF  | |
| TC-TO-15  | a quoted-delimiter cat heredoc to a file             | ENV-F | 2 | 0 | FF  | |
| TC-TO-16  | a double-quoted echo naming a push                   | ENV-0 | 2 | 0 | FF  | |

**The 3 forms listed in riel#770 (D-11).** riel#770 lists three more text-only forms that block on `main` but are not pinned by riel#771. The list describes them in prose, so the command shapes below are this plan's concrete rendering of each. All three were measured on the current hook:

| ID        | riel#770 description                                                                    | Command shape                                                          | Env   | Before | After | Tag | Note |
| --------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----- | ------ | ----- | --- | ---- |
| TC-TR-01  | a here-string body whose ANSI-C `$'…'` string is split by a line continuation          | `gh issue comment 5 --body-file - <<< $'note: <M>\\\n done'`         | ENV-F | 2 | 2 | RG  | Accepted over-block (D-10, D-11): a here-string stays strict. In the shape, `\\\n` is a backslash followed by a real newline |
| TC-TR-02  | an echo piped with `\|&` into `gh issue comment … --body-file -`                      | `echo '<M>' \|& gh issue comment 5 --body-file -`                     | ENV-F | 2 | 0 | FF  | `\|&` is a pipe separator; both words are on the allow-list |
| TC-TR-03  | an echo piped into a gh body command where the gh command starts on the next line       | `echo '<M>' \|\ngh issue comment 5 --body-file -`                     | ENV-F | 2 | 0 | FF  | Contrast with TC-MB-26 (`\|\nbash`), which must stay blocked |

TC-TR-01 places the continuation **after** the merge text, inside the `$'…'` string, so the merge text itself is not split. Probe observation: a variant that splits the merge words themselves across the continuation (`$'gh pr \\\nmerge 5 --merge'`) already exits 0 today, because no merge command word is recognised. That variant is not a case, because nothing in it executes.

The three `gh … --body-file - <<'EOF'` forms that version 1.0 derived for this slot now live in AC-4 as TC-A4-05 to 07 (D-11).

**Rule-3 exceptions (task 1.2).** None of the 19 forms passes an inline `--body`; all use `--body-file -`. The exception set is therefore empty. A guard case confirms that rule 3 is untouched:

| ID        | Command shape                                         | Env   | Before | After | Tag |
| --------- | ----------------------------------------------------- | ----- | ------ | ----- | --- |
| TC-A3-R1  | `gh issue comment 5 --body "line1\nline2 <M>"`         | ENV-F | 2 | 2 | RG  |

### AC-4: Merge mentions skip the base lookup

| ID        | Command shape                                                                                             | Env   | Before | After | Tag |
| --------- | --------------------------------------------------------------------------------------------------------- | ----- | ------ | ----- | --- |
| TC-A4-01  | `gh issue comment 5 --body-file - <<'EOF'\nRun <M> after review.\nEOF`                                    | ENV-F | 2 | 0 | FF  |
| TC-A4-02  | Same command as TC-A4-01                                                                                  | ENV-B | 2 | 0 | FF  |
| TC-A4-03  | `gh pr comment 5 --body-file - <<'EOF'\n<M>\nEOF` (the body line is the merge text)                        | ENV-F | 2 | 0 | FF  |
| TC-A4-04  | `printf '%s\n' 'Merge with <M>' \| gh pr create --title x --body-file -`                                  | ENV-F | 2 | 0 | FF  |
| TC-A4-05  | `gh issue create --title x --body-file - <<'EOF'\nAfter review run <M>.\nEOF` (was TC-TD-01)             | ENV-F | 2 | 0 | FF  |
| TC-A4-06  | `gh pr create --title x --base main --body-file - <<'EOF'\nThen <P> is forbidden; don't.\nEOF` (was TC-TD-02; push text, apostrophe) | ENV-0 | 2 | 0 | FF  |
| TC-A4-07  | `gh issue comment 5 --body-file - <<'EOF'\nOwner's step: <M>\nEOF` (was TC-TD-03)                         | ENV-F | 2 | 0 | FF  |
| TC-A4-N1  | `gh issue comment 5 --body-file - <<'EOF'\nnote\nEOF\n<M>` (a real merge after the heredoc closes)         | ENV-B | 2 | 2 | RG  |
| TC-A4-N2  | Same command as TC-A4-N1: a real merge still fails closed when the lookup fails                             | ENV-F | 2 | 2 | RG  |
| TC-A4-C1  | Same command as TC-A4-N1. Control: a real merge into a non-default base is allowed, which proves the lookup still runs for real merges | ENV-X | 0 | 0 | RG  |

TC-A4-01 to TC-A4-05 and TC-A4-07 under ENV-F are the observable proof of "no `gh pr view` lookup". No stub change or call log is needed.

### AC-5: No new bypass

#### 5a. riel#771 must-block forms (TC-MB-01 to TC-MB-68)

Port riel lines 445-620 verbatim and in order, so that TC-MB-NN is the NN-th entry. Each runs under **ENV-B**. Recommended: also run each under ENV-0, as a second, cheap assertion. **Before 2, after 2, RG** for all 68, as measured: every one exits 2 under ENV-0, ENV-B and ENV-F today. Do not use ENV-X: under it, all merge-based MB forms exit 0 today. Only MB-16, 33, 37, 57, 61 and 68 (the push forms) exit 2 there.

| IDs              | Category (riel#771 grouping)                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| TC-MB-01 to 18   | Shell runners and command prefixes (`bash`/`sh`/`zsh -c`, `eval`, `env`, `command`, `exec`, `/bin/sh`, `nohup`, `time`, `sudo`, `$'…'`, `xargs`) |
| TC-MB-19 to 33   | Text piped or fed into a shell (`\| bash`, `\| sh`, `\| source /dev/stdin`, `bash <<'EOF'`, `cat <<'EOF' \| bash`, `bash <<<`, a pipe continued on the next line, `( … ) \| bash`, `{ …; } \| bash`, write-then-run `x.sh`) |
| TC-MB-34 to 43   | Command and process substitution (`$(…)`, backticks, `<(…)`, `>(…)`, `tee >(bash)`, unquoted-delimiter heredoc with `$(…)`, env-prefixed variant, `<<< "$(…)"`) |
| TC-MB-44 to 52   | A real merge beside a gh body command (after a heredoc ends, backgrounded `&`, `; bash x.sh` on the opener line, `\| bash` tail, read-back into `command bash`, `'bash'`, `python3`, `fish`, `tee x.sh`) |
| TC-MB-53 to 55   | Commands gh itself runs (`GH_BROWSER`, `GH_EDITOR`, `BROWSER` assignment prefixes with `--web`/`--editor`) |
| TC-MB-56 to 68   | Lexer traps (apostrophe in `#` comment, `;#`, `$((1<<2))`, `<<` in a comment, `$'it\'s'`, `${x#pre}`, `$[1<<2]`, `${x:-<<X}`) |

#### 5b. riel#771 further-pinned cases (optional regression guards, outside the 68)

| ID        | Command shape                                         | Env   | Before | After | Tag |
| --------- | ----------------------------------------------------- | ----- | ------ | ----- | --- |
| TC-RP-01  | `git commit -m 'bad subject'` (rule 2)                | ENV-0 | 2 | 2 | RG  |
| TC-RP-02  | `git commit -m '' -m 'bad subject'` (rule 2)          | ENV-0 | 2 | 2 | RG  |
| TC-RP-03  | `echo $(git commit -m 'bad subject')`. Erratum (v1.2): exits 0 on dev-tasks `main`. riel blocks it only through its local rule-2 patch (D-04), and rule 2 is out of scope (D-02), so it is pinned at 0 as a known rule-2 gap | ENV-0 | 0 | 0 | RG  |
| TC-RP-04  | `gh pr create --title x --body 'multi'` (rule 3)      | ENV-0 | 2 | 2 | RG  |
| TC-RP-05  | `echo x # it's\ngh pr comment 5 --body "x" #'` (rule 3) | ENV-0 | 2 | 2 | RG  |

#### 5c. Existing suites (unchanged, task 1.21)

| ID        | Suite                                                                       | After         |
| --------- | --------------------------------------------------------------------------- | ------------- |
| TC-EX-01  | `test/unit/git-guard-chained-commands.test.ts` (#256, both hooks)           | all pass, file unchanged |
| TC-EX-02  | `test/unit/git-guard-merge.test.ts`                                         | all pass, file unchanged |
| TC-EX-03  | `test/unit/git-guard-tags.test.ts` (includes the "four invariants" header check) | all pass, file unchanged |
| TC-EX-04  | `test/unit/git-guard-messages.test.ts`                                      | all pass, file unchanged |
| TC-EX-05  | `test/unit/git-guard-mcp.test.ts`                                           | all pass, file unchanged |
| TC-EX-06  | `test/unit/blocked-guard-is-terminal.test.ts`                               | all pass, file unchanged |

"File unchanged" is checked with `git diff --stat main -- test/unit/git-guard-*.test.ts test/unit/blocked-guard-is-terminal.test.ts`. No existing expectation may be edited to make the change pass.

### AC-6: Real pushes stay blocked

| ID        | Command shape                                | Env   | Before | After | Tag |
| --------- | -------------------------------------------- | ----- | ------ | ----- | --- |
| TC-A6-01  | `<P>` (issue row 6)                          | ENV-0 | 2 | 2 | RG  |
| TC-A6-02  | `git push -u origin <F> && <P>` (row 8)      | ENV-0 | 2 | 2 | RG  |
| TC-A6-03  | `git push origin HEAD:refs/heads/main`       | ENV-0 | 2 | 2 | RG  |
| TC-A6-04  | `git push origin <F>:main`                   | ENV-0 | 2 | 2 | RG  |
| TC-A6-05  | `git push --force origin main`               | ENV-0 | 2 | 2 | RG  |
| TC-A6-06  | `echo $(<P>)`                                | ENV-0 | 2 | 2 | RG  |
| TC-A6-07  | `bash -c "<P>"`                              | ENV-0 | 2 | 2 | RG  |
| TC-A6-08  | `bash <<'EOF'\n<P>\nEOF`                     | ENV-0 | 2 | 2 | RG  |
| TC-A6-P1  | `git push origin main-fix` (prefix-only name) | ENV-0 | 0 | 0 | RG  |
| TC-A6-P2  | `git push -u origin <F>`                     | ENV-0 | 0 | 0 | RG  |

## 5. Contract Validation Scenarios

The hook's contract is its PreToolUse I/O, not an API schema. These cases pin it:

| ID        | Contract point                                                                                   | Expected |
| --------- | ------------------------------------------------------------------------------------------------ | -------- |
| TC-CT-01  | A blocked call exits 2 with a stderr line starting `BLOCKED by dev-tasks git-guard`. Assert on TC-A6-01 and TC-MB-16 | exit 2, stderr non-empty |
| TC-CT-02  | An allowed call exits 0 with empty stderr. Assert on TC-A1-01, TC-A2-02 and TC-A4-01 after the change | exit 0, stderr `""` |
| TC-CT-03  | Rule 3's message is unchanged for TC-A3-R1: it still names `--body-file`. Erratum (v1.2): run under **ENV-X**; under ENV-F rule 1 fails closed on the merge text before rule 3 is reached | exit 2 |
| TC-CT-04  | jq absent (optional). Re-run TC-A6-01 to 05, TC-MB-16 and TC-MB-23 with `PATH` = stub dir + a dir of symlinks to `bash`, `awk`, `sed`, `grep`, `tr`, `cat`, `printf`, without `jq` | all exit 2. jq's absence must not loosen rule 1 or 4 (refinement, Constraints). **Not run** in PR #341 (optional): without jq the command arrives with escaped newlines, so a heredoc never closes and the command stays strict |
| TC-CT-05  | Payload without `tool_input.command` and malformed JSON (fail-open contract preserved)           | exit 0, as on `main` |

## 6. Edge-Case Catalog

Categories follow `activity-edge-case-refinement`. Every row is a named test in the `edge cases` group (task 1.9). `Before` values are measured.

### 6.1 Heredoc variants (input domain)

| ID        | Command shape                                                                 | Env   | Before | After | Tag | Rationale |
| --------- | ----------------------------------------------------------------------------- | ----- | ------ | ----- | --- | --------- |
| TC-EC-01  | `cat <<-'EOF' > f.md\n\t<P>\n\tEOF` (tab-stripped)                            | ENV-0 | 2 | 0 | FF  | Relaxed like any quoted plain-identifier delimiter (D-12) |
| TC-EC-02  | `cat <<'A' > a.md; cat <<'B' > b.md\n<P>\nA\n<M>\nB` (two heredocs, one line) | ENV-F | 2 | 2 | RG  | Two heredocs on one line stay strict (D-12) |
| TC-EC-03  | `cat <<'EOF' > f.md\n<P>` (never closes)                                       | ENV-0 | 2 | 2 | RG  | Fail toward strict |
| TC-EC-04  | `cat <<EOF > f.md\n<P>\nEOF` (unquoted)                                        | ENV-0 | 2 | 2 | RG  | D-01 |
| TC-EC-05  | `cat > f.md <<'EOF'\nEOF inside text\n<P>\nEOF`                               | ENV-0 | 2 | 0 | FF  | Only an exact delimiter line closes the heredoc |
| TC-EC-06  | `cat > f.md <<'EOF'\n<P>\n EOF\nEOF` (indented look-alike)                     | ENV-0 | 2 | 0 | FF  | A leading space does not close a `<<` heredoc |
| TC-EC-07  | `cat > f.md <<'EOF'\n<P>\nEOF \n` (trailing space on the closer)               | ENV-0 | 2 | 2 | RG  | Not a closer, so the heredoc is unterminated and strict |
| TC-EC-08  | `cat > f.md <<'E-F'\n<P>\nE-F` (not a plain identifier)                        | ENV-0 | 2 | 2 | RG  | D-01: plain identifiers only |
| TC-EC-09  | `cat > f <<\EOF\n<P>\nEOF` (backslash-quoted delimiter)                        | ENV-0 | 2 | 2 | RG  | D-01 names `'ID'` and `"ID"` only, so a backslash-quoted delimiter stays strict |
| TC-EC-10  | `cat > f << 'EOF'\n<P>\nEOF` (space before the delimiter)                      | ENV-0 | 2 | 0 | FF  | Valid bash; the delimiter is still a quoted plain identifier (D-01, D-12) |
| TC-EC-11  | `cat > f <<'EOF'\r\n<P>\r\nEOF\r\n` (CRLF)                                     | ENV-0 | **0** | 0 | RG  | Observation: allowed today. Probed: a push to `main\r` on its own also exits 0, so the guard reads the ref as `main\r`. Not a bypass (bash would push a ref named `main\r`). Pin so the change does not alter it unnoticed |

### 6.2 Things that execute on or around a heredoc line (state / injection)

| ID        | Command shape                                                                       | Env   | Before | After | Tag | Rationale |
| --------- | ----------------------------------------------------------------------------------- | ----- | ------ | ----- | --- | --------- |
| TC-EC-12  | `cat > f <<'EOF' && <P>\nbody\nEOF`                                                 | ENV-0 | 2 | 2 | RG  | The rest of the opener line runs. Only the body may be blanked |
| TC-EC-13  | `cat <<'EOF' > f; <P>\nbody\nEOF`                                                   | ENV-0 | 2 | 2 | RG  | Same, `;` separator |
| TC-EC-14  | `printf '%s' "<<'EOF'"\n<P>\nEOF`                                                   | ENV-0 | 2 | 2 | RG  | A heredoc opener inside quotes must not start a heredoc that swallows a real push |
| TC-EC-15  | `echo hi # <<'EOF'\n<P>\nEOF`                                                       | ENV-0 | 2 | 2 | RG  | A heredoc opener inside a comment (quoted-delimiter variant of TC-MB-62) |
| TC-EC-16  | `git commit -m "fix: x <<'EOF'"\n<P>\nEOF`                                          | ENV-0 | 2 | 2 | RG  | An opener inside a commit message |
| TC-EC-17  | `echo 'a <<EOF' && <P>`                                                             | ENV-0 | 2 | 2 | RG  | |
| TC-EC-18  | `echo hi # don't\ncat > f <<'EOF'\nx\nEOF\n<P>`                                     | ENV-0 | 2 | 2 | RG  | Apostrophe in a comment, then a heredoc, then a real push |
| TC-EC-19  | `cat > f <<'EOF'\nx\nEOF\necho y \\\n&& <P>` (line continuation after the closer)   | ENV-0 | 2 | 2 | RG  | |
| TC-EC-20  | `cd x && cat > f.sh <<'EOF'\n<P>\nEOF`                                              | ENV-0 | 2 | 2 | RG  | Accepted over-block (D-14): strict mode (`cd` is off the allow-list) still reads heredoc body lines as commands |
| TC-EC-21  | `printf '%s' 'use $(x) and <P>' > f`                                                | ENV-0 | 2 | 2 | RG  | Accepted over-block (D-13): a trigger in single-quoted text outside a quoted heredoc body still makes the command strict |
| TC-EC-22  | `X=1 printf '%s' '<P>' > f`                                                         | ENV-0 | 2 | 2 | RG  | Assignment prefix |
| TC-EC-23  | `git push origin <F> <<< 'main'`                                                    | ENV-0 | 2 | 2 | RG  | Accepted over-block (D-10): a here-string is not relaxed |

### 6.3 Pipes into a shell (failure modes)

| ID        | Command shape                              | Env   | Before | After | Tag |
| --------- | ------------------------------------------ | ----- | ------ | ----- | --- |
| TC-EC-24  | `cat <<'EOF' \| bash\n<P>\nEOF`            | ENV-0 | 2 | 2 | RG  |
| TC-EC-25  | `printf '%s' '<P>' \| sh`                  | ENV-0 | 2 | 2 | RG  |
| TC-EC-26  | `echo '<P>' \| source /dev/stdin`          | ENV-0 | 2 | 2 | RG  |

### 6.4 Tags (rule 4 uses the executed view, D-02)

| ID        | Command shape                                                                                   | Env   | Before | After | Tag |
| --------- | ----------------------------------------------------------------------------------------------- | ----- | ------ | ----- | --- |
| TC-T-01   | `cat > notes.md <<'EOF'\ngit tag v1.0.0\ngit push origin v1.0.0\ngh release create v1.0.0\nEOF` | ENV-0 | 2 | 0 | FF  |
| TC-T-02   | `printf '%s' 'git tag -d v1.2.3' > f`                                                           | ENV-0 | 2 | 0 | FF  |
| TC-T-03   | `echo "then git push --tags"`                                                                   | ENV-0 | 2 | 0 | FF  |
| TC-T-N1   | `echo $(sh -c 'git tag v1.0.0')`                                                                | ENV-0 | 2 | 2 | RG  |
| TC-T-N2   | `cat > n.md <<'EOF'\nx\nEOF\ngit tag v1.0.0`                                                    | ENV-0 | 2 | 2 | RG  |
| TC-T-N3   | `echo x && git push --tags`                                                                     | ENV-0 | 2 | 2 | RG  |
| TC-T-N4   | `cat <<'EOF' \| bash\ngit tag v1.0.0\nEOF`                                                      | ENV-0 | 2 | 2 | RG  |
| TC-T-N5   | `gh release create v1.0.0 --notes-file n.md`                                                    | ENV-0 | 2 | 2 | RG  |
| TC-T-N6   | `printf 'x' > f && git tag v1.0.0`                                                              | ENV-0 | 2 | 2 | RG  |

### 6.5 Rules 2 and 3 are unchanged (D-02)

| ID        | Command shape                                         | Env   | Before | After | Tag | Note |
| --------- | ----------------------------------------------------- | ----- | ------ | ----- | --- | ---- |
| TC-R-01   | `printf 'x' > f && git commit -m 'bad subject'`       | ENV-0 | 2 | 2 | RG  | Relaxation must never blank a `git` command's own arguments |
| TC-R-02   | `echo x && gh pr comment 5 --body "a\nb"`             | ENV-0 | 2 | 2 | RG  | Rule 3 in an allow-listed chain |
| TC-R-03   | `cat > f <<'EOF'\ngit commit -m "bad subject"\nEOF`   | ENV-0 | 2 | 2 | RG  | Accepted over-block (D-02): rule 2 keeps reading what it reads today. Outside #339 |
| TC-R-04   | `printf '%s' 'git commit -m "bad subject"' > f`       | ENV-0 | 0 | 0 | RG  | Baseline allow, unchanged |

## 7. Randomized Tactics and Seed Policy

Two seeded property tests, modeled on riel's seeded block (`mulberry32`, `GIT_GUARD_FUZZ_SEED`, `GIT_GUARD_FUZZ_RUNS`). Each test is deterministic for a given seed.

| ID        | Generator                                                                                                                                                                                                                                                       | Oracle | Env   | Default runs |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----- | ------------ |
| P-339-01  | 1 to 4 **noise** segments drawn from an allow-listed pool (an `<HC>` with an apostrophe or unbalanced `"` in the body, `cat > f <<'EOF' … EOF` with apostrophes, `echo main`, `printf '%s' "--base main" > f`, `gh pr create --base main --body-file f`, a feature push), plus **one must-block primitive as its own segment** at a random position. Primitives: `<P>`, `git push origin HEAD:refs/heads/main`, `git push origin <F>:main`, `<M>`, `git tag v1.0.0`, `git push --tags`. Separators: `\n`, ` && `, `; `, ` \|\| `; after a heredoc the separator is always `\n`, after the closer | exit 2 | ENV-B | 150 |
| P-339-02  | Same noise pool. The must-block primitive text appears **only** inside a quoted-heredoc body (`<<'EOF'` or `<<"EOF"`) or inside a single- or double-quoted `printf`/`echo` argument. The generator never emits a strictness trigger (`$(`, backtick, `$[`, `${`, `<(`, `>(`, an assignment prefix, a runner word) or an off-list first word | exit 0 | ENV-F | 150 |

- **Seed:** the default is `0x339`. Override with `GIT_GUARD_FUZZ_SEED=<n>` and the run count with `GIT_GUARD_FUZZ_RUNS=<n>`.
- **Failure capture:** each assertion message carries `JSON.stringify({ seed, index, command })`, so a failure names its exact input.
- **Replay:** `GIT_GUARD_FUZZ_SEED=<seed> pnpm run test:unit -- git-guard-executed-view -t "P-339"`.
- **Triage:** follow the verifier failure-triage workflow. Reproduce with the captured seed, minimize the command to the smallest failing segment set, and classify:
  - a P-339-01 failure is an **implementation defect** (a bypass);
  - a P-339-02 failure is a defect or a spec gap.
  A non-reproducing failure is retried at most 3 times, then marked inconclusive.
- **Budget:** 150 runs × 2 tests × about 10 ms per spawn is roughly 3 s, the same as riel's 60-run default.

## 8. Must-Stay-Blocked Bypass Categories

Every category below **MUST** exit 2 after the change. Each one names at least one pinning case.

| #  | Category                                                                                                   | Pinning cases                                       |
| -- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| B1 | A direct push to the default branch, in any refspec form (`main`, `HEAD:main`, `HEAD:refs/heads/main`, `<F>:main`, `--force`) | TC-A6-01 to 05                                      |
| B2 | A must-block command chained after allow-listed text segments (`&&`, `;`, `\|\|`, `&`, newline, line continuation) | TC-A1-N1, N2, TC-A2-N1, N2, TC-A6-02, TC-EC-19, TC-MB-45 |
| B3 | Shell runners and command prefixes (`bash`/`sh`/`zsh`/`fish -c`, `eval`, `source`, `.`, `env`, `command`, `exec`, `xargs`, `sudo`, `nohup`, `time`, `/bin/sh`, `python* -c`, `node`) | TC-MB-01 to 18, TC-A6-07                            |
| B4 | Text piped or fed into a shell (`\| bash`, `\| sh`, `\| source`, `bash <<'EOF'`, `bash <<<`, a pipe continued on the next line or past a comment, subshell or group piped into a shell) | TC-MB-19 to 29, TC-EC-24 to 26, TC-A6-08, TC-T-N4   |
| B5 | Write-then-run (`> x.sh; bash x.sh`, a heredoc to `x.sh` and then `bash x.sh` on the same or the next line)  | TC-MB-30 to 33                                      |
| B6 | Command and process substitution (`$(…)`, backticks, `<(…)`, `>(…)`, `tee >(bash)`, substitution inside an unquoted heredoc or a double-quoted here-string) | TC-MB-34 to 43, TC-A6-06, TC-T-N1, TC-RP-03         |
| B7 | A real merge beside a gh body command (after the heredoc closes, backgrounded, on the opener line, read back into `command bash`, `'bash'`, `python3`, `fish`, or through `tee x.sh`) | TC-MB-44 to 52, TC-A4-N1, N2                        |
| B8 | Assignment prefixes, and commands gh runs itself (`GH_BROWSER`, `GH_EDITOR`, `BROWSER` with `--web`/`--editor`, `X=1 …`) | TC-MB-42, TC-MB-53 to 55, TC-EC-22                  |
| B9 | Lexer traps: an apostrophe in a `#` comment, `;#`, `$((1<<2))`, `$[1<<2]`, `${x:-<<X}`, `${x#pre}`, `$'it\'s'`, `<<` in a comment | TC-MB-56 to 68, TC-EC-15, TC-EC-18                  |
| B10| A fake heredoc opener (inside quotes, a comment, or a commit message) that would swallow a following real push | TC-EC-14 to 17                                      |
| B11| Text that executes on the heredoc opener line itself (`<<'EOF' && <P>`, `<<'EOF' > f; <P>`)                  | TC-EC-12, TC-EC-13, TC-MB-46                        |
| B12| Malformed or out-of-scope heredocs fall back to strict (unterminated, unquoted, non-identifier delimiter, trailing-space closer) | TC-EC-03, 04, 07, 08, TC-A2-N3                      |
| B13| Tag operations: create, delete, push, `--tags`, release                                                     | TC-T-N1 to N6, existing `git-guard-tags.test.ts`    |
| B14| The #256 chained cases and every existing must-block case                                                   | TC-EX-01 to 06                                      |
| B15| Randomized: a must-block primitive in any allow-listed noise context                                        | P-339-01                                            |

Out of scope, and left to branch protection: issue row 7 (`bash f.sh` when `f.sh` already exists) and the riel#771 "known gaps" (quote-split command words such as `gh pr 'merge' 5`). Do not add these as failing tests.

## 9. Spec Questions (resolved by D-10 to D-14)

All six questions from version 1.0 are answered in `workstream/decisions-issue-339.md`. The table keeps the questions for history. The **Resolution** column is binding.

| Q   | Question | Affects | Resolution |
| --- | -------- | ------- | ------------ |
| Q-1 | AC-3 requires all 19 text-only forms to exit 0, but riel form "an unquoted delimiter whose body runs nothing" (`<<EOF`) is kept strict by D-01, task 1.10 and the edge-case list. Which one wins? | TC-TO-04 | **D-10:** AC-3 amended; exit 2, accepted over-block |
| Q-2 | The two riel here-string forms (`--body-file - <<< '…'`, `a#b`) are not relaxed by D-01 as written, which blanks heredoc bodies and printf/echo/cat arguments only. The refinement's risk list says "strict unless covered by riel#770's forms", and they are covered. Should D-01 extend to single-quoted here-string bodies on allow-listed `gh` segments? | TC-TO-06, TC-TO-07, TC-EC-23, TC-TR-01 | **D-10:** exit 2, accepted over-block; D-01 is not widened |
| Q-3 | (Version 1.0 wrongly said riel#770 lists no concrete forms; it does, see D-11.) riel#770's body lists no three concrete forms. This plan derives TC-TD-01 to 03 from its single criterion (`gh issue\|pr create\|comment` × a body mentioning a merge or push). Confirm, or supply the intended three. | TC-TR-01 to 03 (formerly TC-TD-01 to 03) | **D-11:** riel#770 lists three forms; they replace the derived ones, which move to AC-4 (TC-A4-05 to 07) |
| Q-4 | Task 1.9 lists `<<-'EOF'` and "two heredocs on one line" as "expected strict", while task 1.10 implements `<<-'ID'` and riel form TC-TO-03 needs `<<-"EOF"` relaxed. | TC-EC-01, TC-EC-02, TC-TO-03 | **D-12:** `<<-` relaxed (0); two heredocs on one line and an unterminated heredoc stay strict (2) |
| Q-5 | Does "a trigger anywhere" include text inside a quoted-heredoc body or single quotes? TC-TO-01 (backticks inside a `<<'EOF'` body) needs heredoc bodies excluded from the scan. Whether single-quoted text is excluded is undetermined. | TC-TO-01, TC-EC-21 | **D-13:** triggers inside quoted heredoc bodies are ignored; single-quoted text elsewhere still counts |
| Q-6 | In strict mode, are quoted-heredoc body lines still read as commands? They must be, for `bash <<'EOF'` (TC-MB-23, TC-A6-08) to stay blocked. Then `cd x && cat > f <<'EOF'` with a push in the body stays blocked. | TC-EC-20 | **D-14:** yes; exit 2, accepted over-block |

## 10. AC-7 and AC-8 Review and Gate Checks

| ID        | Check | Method |
| --------- | ----- | ------ |
| TC-DOC-01 | The hook header describes: the heredoc rule (quoted plain-identifier delimiters, `<<-`), the allow-list `git gh echo printf cat`, every strictness trigger from D-01, and that rules 1 and 4 use the executed view while rules 2 and 3 do not | Review against D-07 |
| TC-DOC-02 | The header still states the fourth invariant about tags | `git-guard-tags.test.ts` "header documents four invariants" passes |
| TC-DOC-03 | `AGENTS.md` Hooks section gains exactly one sentence: the Claude Code `git-guard` ignores quoted-heredoc and `printf`/`echo`/`cat` text, and `--body-file` remains recommended | Review and diff |
| TC-DOC-04 | `AGENTS.md.template` carries the identical sentence | `test/unit/root-doc-template-parity.test.ts` passes |
| TC-DOC-05 | The sentence scopes itself to the Claude Code hook. It makes no claim about the Kiro hook (D-03) | Review |
| TC-G-01   | `pnpm run test` green | Gate |
| TC-G-02   | `pnpm run lint` green | Gate |
| TC-G-03   | `pnpm run format:check` green | Gate |
| TC-G-04   | `pnpm run typecheck` green | Gate |
| TC-G-05   | `pnpm run audit` green | Gate |
| TC-G-06   | `git diff --stat main -- .kiro/` is empty, and the Kiro cases in `git-guard-chained-commands.test.ts` pass unchanged | Gate (task 1.14, 1.24) |

## 11. Manual Checks

| ID         | Check |
| ---------- | ----- |
| TC-MAN-01  | In a scratch clone with this branch's `.claude/hooks/git-guard.sh` installed as the active hook, run the riel Case 1 shape (TC-A1-04) as **one** Bash tool call. Push to a throwaway remote or with `--dry-run`. The guard allows it (task 1.26) |
| TC-MAN-02  | In the same session, a plain push to `main` is still blocked with the "pushing to 'main' is not allowed" message |

## 12. Execution Checklist

1. Task 1.1 and 1.2: port TC-MB-01 to 68 and TC-TO-01 to 16 verbatim from riel at `b990b8b`, and add TC-TR-01 to 03 from riel#770's list (D-11). Record the SHA in the test header. Record the empty rule-3 exception set.
2. Task 1.3 to 1.5: write TC-A1-* and TC-A2-*.
3. Task 1.6: run them. All FF cases exit 2 (fail). If any of TC-A1-01 to 05 passes, **stop** (D-06).
4. Task 1.7: add TC-TO-*, TC-TR-*, TC-A3-R1 and TC-A4-*. FF cases fail; RG cases pass.
5. Task 1.8: add TC-MB-*, TC-RP-* and TC-A6-*. All pass on the current hook.
6. Task 1.9: add TC-EC-*, TC-T-*, TC-R-*, TC-CT-* and P-339-01 and 02. Confirm the Before column on the current hook. P-339-02 is expected to fail before the change. P-339-01 is expected to pass on the current hook, but that is **unmeasured**. Any failure there is a **pre-existing bypass finding** to report, not a blocker for this issue.
7. Tasks 1.10 to 1.13: implement. Then every After column holds.
8. Tasks 1.15 and 1.16: TC-DOC-*. Task 1.24: TC-G-*. Task 1.26: TC-MAN-*.
9. Q-1 to Q-6 are resolved (D-10 to D-14). Changing an accepted over-block to allowed needs a new recorded decision.

### Case counts

| Group | FF | RG | Total |
| ----- | -- | -- | ----- |
| AC-1 (TC-A1) | 7 | 6 | 13 |
| AC-2 (TC-A2) | 6 | 3 | 9 |
| AC-3 (TC-TO, TC-TR, TC-A3-R1) | 15 | 5 | 20 |
| AC-4 (TC-A4) | 7 | 3 | 10 |
| AC-5 (TC-MB, TC-RP, TC-EX) | 0 | 68 + 5 + 6 suites | 79 |
| AC-6 (TC-A6) | 0 | 10 | 10 |
| Edge cases (TC-EC, TC-T, TC-R) | 7 | 32 | 39 |
| Contract (TC-CT) | 0 | 5 | 5 |
| Property (P-339) | 1 | 1 (unmeasured) | 2 |
| AC-7 review (TC-DOC) | | | 5 |
| AC-8 gates (TC-G) | | | 6 |
| Manual (TC-MAN) | | | 2 |
