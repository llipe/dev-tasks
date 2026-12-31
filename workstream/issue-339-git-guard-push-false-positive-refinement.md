# Issue Refinement: 339 - git-guard still blocks a feature-branch push as a push to main

## Changelog

| Version | Date       | Summary            | Author                    |
| ------- | ---------- | ------------------ | ------------------------- |
| 1.2     | 2026-11-03 | Drift reconciliation of the PR #341 audit, confirmed by @llipe: extra strictness triggers recorded (D-15); `>&`, `<&` and `&>` do not split a command (D-16); D-11 source corrected (D-17) | @llipe / product-engineer |
| 1.1     | 2026-11-02 | AC-3 amended: unquoted-heredoc and here-string forms stay blocked as accepted over-blocks (D-10, D-11); D-12 to D-14 clarify the heredoc rules | @llipe / product-engineer |
| 1.0     | 2026-11-02 | Initial refinement | @llipe / product-engineer |

## Summary

- **Goal:** `.claude/hooks/git-guard.sh` judges pushes, merges and tag operations only by commands that actually run, so a feature push chained with `gh pr create --base main`, and text that only mentions a push (a quoted heredoc body, `printf`/`echo`/`cat` arguments), are no longer blocked (D-01, D-02).
- **Root cause (confirmed):** `command_segments()` tracks quotes but not heredocs. An apostrophe inside a quoted heredoc body (`don't`, `owner's`) opens a phantom single quote, the following newlines become spaces, and the push segment absorbs a later `--base main` (D-09). Separately, every heredoc body line is read as its own command (Case 5), and a command word after `"` is read as executed (Case 4, the same match that blocks `bash -c "…"`).
- **Primary user impact:** agents stop at every false block (the "blocked guard is a decision" rule), so each one costs a human decision; in `llipe/riel` a coordination PR waited hours for one.
- **Approach:** an allow-list in bash and awk with no new runtime dependency (D-01):
  - the segmenter becomes heredoc-aware for **quoted plain-identifier delimiters only** (`<<'EOF'`, `<<"EOF"`); an unquoted delimiter (`<<EOF`) keeps today's behavior;
  - non-executed text (heredoc bodies, `printf`/`echo`/`cat` arguments) is blanked **only** when every segment's first command word is on the allow-list `git`, `gh`, `echo`, `printf`, `cat`;
  - the implementation also keeps a command strict on an ANSI-C quote, `!`, a comment, any other `<<`, `printf -v`, `git -c`, hook-path text, and text fed to anything but `git commit`, `gh issue` or `gh pr` (D-15); redirections such as `2>&1` do not split a command (D-16);
  - any `$(`, backtick, `$[`, `${`, `<(`, `>(`, assignment prefix (`VAR=… cmd`), or interpreter/runner word (`bash`, `sh`, `zsh`, `eval`, `source`, `.`, `env`, `command`, `exec`, `xargs`, `sudo`, `nohup`, `time`, `python*`, `node`, `fish`, …) anywhere makes the **whole command strict**, which is today's behavior.
- **Rules using the executed view:** rule 1 (`git push`, `git merge`, `gh pr merge`) and rule 4 (tags). Rule 2 (Conventional Commits) and rule 3 (inline `--body`) are unchanged (D-02).
- **Non-goals:**
  - the Kiro hook `.kiro/hooks/scripts/git-guard.sh`, tracked as a follow-up issue (D-03, D-08);
  - a real shell parser (`shfmt`, `bashlex`) (D-01);
  - row 7 of the issue (`bash f.sh` running a file that pushes): out of scope for a text guard, covered by branch protection;
  - riel's local rule 2 patch and the `--squash`/`--merge` wording (D-04);
  - branch-guard false positives.

## Acceptance Criteria

- [ ] **AC-1: Chained feature push is allowed.** Given the Claude hook and default branch `main`, when the command is a quoted heredoc commit whose body contains an apostrophe, then `git push -u origin feat/x` (optionally `2>&1 | grep -v '^remote'`), then `gh pr create --base main … --body-file f`, then the hook exits 0 (D-06, D-09).
- [ ] **AC-2: Non-executed text is allowed.** `printf '%s' "git push origin main" > f.txt` and `cat > f.sh <<'EOF'` / `git push origin main` / `EOF` exit 0 (issue rows 4–5).
- [ ] **AC-3: riel text-only forms are allowed.** Each of the 19 text-only forms in `llipe/riel#770` (16 pinned by riel#771, plus the 3 listed in the owner's first comment on riel#770, D-11, D-17) that mentions a push, merge or tag exits 0. Two kinds stay blocked: forms that rule 3 (inline `--body`) blocks, and forms that use an unquoted heredoc delimiter (`<<EOF`) or a `<<<` here-string. The second kind is pinned at exit 2 as an accepted over-block, with the reason in the test (D-02, D-05, D-10).
- [ ] **AC-4: Merge mentions are allowed.** A `gh issue|pr create|comment --body-file -` fed from a quoted heredoc whose text mentions `gh pr merge` does not reach the `gh pr view` base lookup and exits 0 (D-02, riel#770's first criterion).
- [ ] **AC-5: No new bypass.** All 68 must-block forms in `llipe/riel#771` exit 2 against the Claude hook, as does every existing must-block case in `test/unit/git-guard-*.test.ts`, including #256's chained cases, `$(git push origin main)`, `bash -c "git push origin main"`, `HEAD:refs/heads/main`, assignment prefixes, and `bash <<'EOF'` (D-05).
- [ ] **AC-6: Real pushes stay blocked.** `git push origin main`, and a feature push chained with `git push origin main`, exit 2 (issue rows 6, 8).
- [ ] **AC-7: Contract documented.** The hook's header comment describes the executed view (heredoc rule, allow-list, strictness triggers, rules 1 and 4 only), and the Hooks section of `AGENTS.md` and `AGENTS.md.template` gains one sentence stating that the Claude Code `git-guard` ignores quoted-heredoc and `printf`/`echo`/`cat` text, while `--body-file` remains the recommended form (D-07).
- [ ] **AC-8: Gates pass.** `pnpm test`, `lint`, `format:check`, `typecheck` and `audit` pass; the existing Kiro tests are unchanged and still pass (D-03).

## Constraints

- **Portable awk only:** macOS ships BSD awk, so no gawk-only functions (no 3-argument `match`, no `gensub`), matching the existing `command_segments()`.
- **No new runtime dependency:** jq stays optional, and its absence must not loosen rule 1 or rule 4 (D-01).
- **Fail toward strict:** a heredoc that never closes, an unrecognized delimiter, or any parse the allow-list does not cover keeps today's strict behavior; uncertainty is never resolved by allowing.
- **Kiro unchanged:** `.kiro/hooks/scripts/git-guard.sh` is not touched, and its existing dual-hook tests keep passing (D-03).
- **No runbook required:** the hook does not live under `templates/scripts/` or a workflows directory (FR-49a does not apply).

## Risks and Edge Cases

- **Bypass reopening:** the main risk; riel's #769 deny-list attempt opened 30 bypasses over two QA rounds. Mitigated by the allow-list design (a form nobody anticipated is judged strict) and by AC-5.
- **Commit in an allow-listed chain:** `git` is on the allow-list, so a chain of `git commit -F - <<'EOF' … EOF` and `git push` is relaxed. The relaxation blanks only heredoc bodies and `printf`/`echo`/`cat` arguments, never a `git` command's own arguments.
- **Pipes into a shell:** `cat <<'EOF' | bash`, `printf … | sh` and `echo … | source /dev/stdin` must stay strict, because the pipe target is a runner word.
- **Heredoc variants:** `<<-'EOF'` (tab-stripped), several heredocs on one line, a delimiter that also appears inside the body, and `<<<` here-strings (not heredocs; strict unless covered by riel#770's forms).
- **Lexer traps from riel#771:** an apostrophe in a `#` comment, `;#` comments, `$((1<<2))`, `$[1<<2]`, `${x:-<<X}`, `${x#pre}`, and `$'it\'s'` must not be read as a heredoc start or a quote boundary that relaxes anything.
- **Tag detection (rule 4):** a tag name mentioned in a heredoc body or in `printf` text must be relaxed, while `echo $(sh -c 'git tag v1.0.0')` stays blocked.

## Dependencies

- `llipe/riel#771`, merged: the source of the 68 must-block forms (`scripts/git-guard.test.ts` in riel).
- `llipe/riel#770`, open: the source of the 19 text-only forms and the allow-list direction. riel picks up this fix through `dev-tasks update`, after which riel can close #770.
- #256, closed: introduced segment splitting; its tests must keep passing.
- The Kiro parity follow-up issue (D-08).

## Testing Notes

- **Unit tests:** a new `test/unit/git-guard-executed-view.test.ts` reusing the `runHook` pattern and `test/fixtures/git-guard/bin` stub from `git-guard-chained-commands.test.ts`, run against the Claude hook only. Groups: issue #339 table, apostrophe-in-heredoc, riel#770 must-allow, riel#771 must-block.
- **Test-first:** the AC-1 and AC-2 cases are written first and must fail on `main` (D-06; confirmed failing by D-09).
- **Integration tests:** none; the hook is a standalone script exercised through `spawnSync`.
- **Manual checks:** in a consumer checkout, run the riel Case 1 command shape in one Bash call and confirm it passes; then confirm `git push origin main` is still blocked.
- **Edge-case checks:** the risks list above, each as a named test case.
- **Acceptance-criteria-to-test mapping:**

| AC | Test group |
| --- | --- |
| AC-1 | `issue #339 / apostrophe in heredoc` |
| AC-2 | `issue #339 / non-executed text` |
| AC-3 | `riel#770 text-only forms` |
| AC-4 | `riel#770 text-only forms` (merge mentions) |
| AC-5 | `riel#771 must-block forms`, plus the existing suites |
| AC-6 | `issue #339 / real pushes` |
| AC-7 | review only (docs) |
| AC-8 | CI gates |

## Decisions

| ID                | Decision (short form)                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| issue-339#D-01    | Allow-list in bash and awk, heredoc-aware segmenter; anything that could execute code makes the command strict |
| issue-339#D-02    | The executed view applies to rules 1 and 4; rules 2 and 3 are unchanged                                   |
| issue-339#D-03    | Claude hook only                                                                                         |
| issue-339#D-04    | riel's push path is identical to upstream                                                                |
| issue-339#D-05    | Port the riel#771 must-block and riel#770 text-only matrices                                             |
| issue-339#D-06    | Test-first on the apostrophe case; stop if it does not reproduce                                         |
| issue-339#D-07    | Document in the hook header, `AGENTS.md` and `AGENTS.md.template`                                        |
| issue-339#D-08    | Kiro parity follow-up issue                                                                              |
| issue-339#D-09    | Apostrophe-in-heredoc root cause confirmed by probe                                                      |
| issue-339#D-10    | AC-3 amended: unquoted `<<EOF` and `<<<` forms stay blocked as accepted over-blocks                      |
| issue-339#D-11    | riel#770's three extra forms are the ones its body lists                                                 |
| issue-339#D-12    | `<<-'EOF'` is relaxed like any quoted heredoc                                                            |
| issue-339#D-13    | Strictness triggers inside quoted heredoc bodies are ignored                                             |
| issue-339#D-15    | Extra strictness triggers beyond D-01, failing toward strict                                             |
| issue-339#D-16    | `>&`, `<&` and `&>` are redirections, not separators                                                     |
| issue-339#D-17    | D-11 source corrected: the owner's first comment on riel#770                                             |
| issue-339#D-14    | In strict mode heredoc bodies are still read as commands (accepted over-block)                           |

## Open Questions

- None. The exact text of the 19 riel#770 forms is read from riel's `scripts/git-guard.test.ts` (the 16 pinned as over-block) and from riel#770's body (the other 3) during implementation.
