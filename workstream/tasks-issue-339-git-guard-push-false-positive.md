# Implementation Plan - Issue #339: git-guard push false positives (heredoc and printf text)

Source: `workstream/issue-339-git-guard-push-false-positive-refinement.md`
Wave issue: none

> Note: Standalone `type: bug` issue, not part of a PRD wave. The planner will search for a wave issue at Phase 0 and is expected to find none.

## Relevant Files

- `.claude/hooks/git-guard.sh` - Claude Code guard: `executed_view()` (replaces `command_segments()`): heredoc-aware segmenter, strictness detector, executed view used by rules 1 and 4; header comment (D-01, D-02, D-07)
- `test/unit/git-guard-executed-view.test.ts` - New: the #339 cases, the ported riel matrices, and the edge cases, all run against the Claude hook only (D-03, D-05)
- `test/fixtures/git-guard/bin/gh` - Existing `gh` stub (default branch via `GIT_GUARD_STUB_DEFAULT_BRANCH`); reused unchanged
- `test/unit/git-guard-chained-commands.test.ts`, `git-guard-merge.test.ts`, `git-guard-tags.test.ts`, `git-guard-messages.test.ts`, `git-guard-mcp.test.ts`, `blocked-guard-is-terminal.test.ts` - Existing suites; must keep passing unchanged
- `AGENTS.md`, `AGENTS.md.template` - One sentence in the Hooks section (D-07); kept in parity by `test/unit/root-doc-template-parity.test.ts`
- `docs/runbooks/runbook-troubleshoot-hooks.md` - "guard misfired" step describes the executed view (technical-writer gate)
- `.kiro/hooks/scripts/git-guard.sh` - **Not modified** (D-03); tracked by #340

## Tasks

- [x] 1.0 Implement Issue #339 - https://github.com/llipe/dev-tasks/issues/339: git-guard still blocks a feature-branch push as a push to main

  > Note: Root cause (D-09): `command_segments()` treats a `'` inside a quoted heredoc body as an opening quote, so the following newlines become spaces and the push segment absorbs a later `gh pr create --base main`. The fix is an allow-list (D-01): ignore heredoc text and `printf`/`echo`/`cat` arguments only when every segment's first word is `git`, `gh`, `echo`, `printf` or `cat`. Anything that could execute code (`$(`, a backtick, `$[`, `${`, `<(`, `>(`, an assignment prefix, a runner word) keeps the whole command strict.

  **Port the source matrices**

  - [x] 1.1 Read `scripts/git-guard.test.ts` in `llipe/riel` (as merged by riel#771) and riel#770's body. Extract the 68 must-block forms and the 19 text-only forms (the 16 pinned as over-block plus the 3 listed in riel#770). Record the riel commit SHA in the new test file's header comment (D-05)
  - [x] 1.2 Classify each riel#770 text-only form as must-allow, or as must-block when rule 3 (inline `--body`) blocks it or when it uses an unquoted `<<EOF` delimiter or a `<<<` here-string. Record each must-block form in the test file with a one-line reason. The 3 extra forms are the ones riel#770's body lists (D-02, D-05, D-10, D-11)

  **Write the failing tests first**

  - [x] 1.3 Create `test/unit/git-guard-executed-view.test.ts` with the `runHook` helper pattern and `test/fixtures/git-guard/bin` stub from `git-guard-chained-commands.test.ts`, against `.claude/hooks/git-guard.sh` only (D-03)
  - [x] 1.4 Add the group `issue #339 / apostrophe in heredoc` (AC-1): a quoted heredoc commit whose body contains `don't`, then `git push -u origin feat/x`, then `gh pr create --base main … --body-file f`, expected 0. Add the riel Case 1 shape too: `… 2>&1 | grep -v '^remote'`, a `printf` PR body with a backticked `main` written to a file, then `gh pr create … | tail -1`, expected 0 (D-06, D-09)
  - [x] 1.5 Add the group `issue #339 / non-executed text` (AC-2): `printf '%s' "git push origin main" > f.txt` and `cat > f.sh <<'EOF'` / `git push origin main` / `EOF`, both expected 0
  - [x] 1.6 Run `pnpm run test:unit -- git-guard-executed-view` and confirm that the cases from 1.4 and 1.5 **fail** on the current hook. **Stop condition (D-06):** if the 1.4 cases pass, stop and ask the owner for the exact riel Case 1 command before continuing
  - [x] 1.7 Add the group `riel#770 text-only forms` (AC-3, AC-4) from 1.2, including a `gh issue comment --body-file -` fed from a quoted heredoc that mentions `gh pr merge` (expected 0, with no `gh pr view` lookup). Confirm these cases fail today
  - [x] 1.8 Add the group `riel#771 must-block forms` (AC-5) and the group `issue #339 / real pushes` (AC-6): `git push origin main`, a feature push chained with `git push origin main`, `$(git push origin main)`, `bash -c "git push origin main"`, `git push origin HEAD:refs/heads/main`, and `bash <<'EOF'` with a push in the body, all expected 2. Confirm they **pass** on the current hook, so they guard against regressions
  - [x] 1.9 Add the group `edge cases` for every risk in the refinement doc:
    - `<<-'EOF'` (relaxed, D-12);
    - two heredocs on one line, and a heredoc that never closes (strict);
    - an unquoted `<<EOF` (strict, as today, D-10);
    - a backtick or `$(` inside a quoted heredoc body (relaxed, D-13);
    - `cd x && cat > f <<'EOF'` with push text in the body (blocked, accepted over-block, D-14);
    - `cat <<'EOF' | bash`, `printf … | sh` and `echo … | source /dev/stdin` (blocked);
    - an apostrophe in a `#` comment, `;#`, `$((1<<2))`, `$[1<<2]`, `${x:-<<X}`, `${x#pre}` and `$'it\'s'`;
    - a tag name in heredoc text (expected 0) against `echo $(sh -c 'git tag v1.0.0')` (expected 2) (D-02).

  **Implement**

  - [x] 1.10 Make `command_segments()` heredoc-aware for quoted plain-identifier delimiters (`<<'ID'`, `<<"ID"`, `<<-'ID'`): body lines are collected until the delimiter line and never parsed for quotes or separators. An unterminated heredoc or an unquoted delimiter keeps today's behavior. Portable BSD awk only (D-01)
  - [x] 1.11 Add a strictness detector over the raw command: the command is relaxable only when every segment's first command word is in `git gh echo printf cat` and the command contains none of `$(`, a backtick, `$[`, `${`, `<(`, `>(`, an assignment prefix, or a runner or interpreter word. Anything else is strict (D-01)
  - [x] 1.12 Build the executed view: when the command is relaxable, blank heredoc bodies and the arguments of `printf`/`echo`/`cat` segments, leaving `git` and `gh` arguments intact. When it is strict, the view is the current segment output unchanged (D-01)
  - [x] 1.13 Route rule 1 (`push_targets_ref`, the `git merge` checks, the `gh pr merge` detection and its arguments) and rule 4 (`push_is_tag_push` and the tag create/delete checks) through the executed view. Leave rule 2 (Conventional Commits) and rule 3 (inline `--body`) reading what they read today (D-02)
  - [x] 1.14 Leave `.kiro/hooks/scripts/git-guard.sh` unmodified, and confirm that `git diff --stat` shows no change under `.kiro/` (D-03)

  **Document**

  - [x] 1.15 [repo root] Rewrite the header comment of `.claude/hooks/git-guard.sh` to describe the executed view: the heredoc rule, the allow-list, the triggers that make a command strict, and which rules use it (1 and 4) and which do not (2 and 3) (D-07)
  - [x] 1.16 [repo root] Add one sentence to the Hooks section of `AGENTS.md` and of `AGENTS.md.template`. It says that the Claude Code `git-guard` ignores quoted-heredoc text and `printf`/`echo`/`cat` text that it can show is never executed, and that `--body-file` remains the recommended way to pass bodies. Keep both files identical, so `root-doc-template-parity.test.ts` passes (D-03, D-07)

  **Verify**

  - [x] 1.17 Verify Acceptance Criterion AC-1: the `issue #339 / apostrophe in heredoc` group passes (D-06, D-09)
  - [x] 1.18 Verify Acceptance Criterion AC-2: the `issue #339 / non-executed text` group passes
  - [x] 1.19 Verify Acceptance Criterion AC-3: every must-allow case in the `riel#770 text-only forms` group passes, and the rule-3 exceptions stay blocked (D-02, D-05)
  - [x] 1.20 Verify Acceptance Criterion AC-4: the merge-mention case passes without calling the `gh pr view` stub. Assert this through the stub's behavior or a call-log env var (D-02)
  - [x] 1.21 Verify Acceptance Criterion AC-5: all 68 cases in the `riel#771 must-block forms` group and every existing `test/unit/git-guard-*.test.ts` suite pass (D-05)
  - [x] 1.22 Verify Acceptance Criterion AC-6: the `issue #339 / real pushes` group passes
  - [x] 1.23 Verify Acceptance Criterion AC-7: review the header comment and the `AGENTS.md`/`AGENTS.md.template` diff against D-07; `root-doc-template-parity.test.ts` passes
  - [x] 1.24 Verify Acceptance Criterion AC-8: run `pnpm run test`, `pnpm run lint`, `pnpm run format:check`, `pnpm run typecheck` and `pnpm run audit`, all green. The Kiro cases in `git-guard-chained-commands.test.ts` still pass unchanged (D-03)
  - [x] 1.25 Map acceptance criteria to tests: confirm each of AC-1 to AC-8 has a named test group or review step, matching the table in the refinement doc's Testing Notes, and record the mapping in the PR body
  - [x] 1.26 Manual check: in a scratch clone with this branch's `.claude/hooks/git-guard.sh` installed, run the riel Case 1 shape as one Bash tool call and confirm the guard allows it (the push itself goes to a throwaway remote or uses `--dry-run`). Then confirm that `git push origin main` is still blocked
  - [x] 1.27 Run the edge-case group from 1.9 and confirm every case behaves as expected

## Decisions Consumed

| ID   | Decision (short form)                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------- |
| D-01 | Allow-list in bash and awk, heredoc-aware segmenter; anything that could execute code makes the command strict |
| D-02 | The executed view applies to rules 1 and 4; rules 2 and 3 are unchanged                                        |
| D-03 | Claude hook only; Kiro parity in #340                                                                         |
| D-05 | Port the riel#771 must-block and riel#770 text-only matrices                                                  |
| D-06 | Write the apostrophe case first; stop if it does not reproduce                                                |
| D-07 | Document in the hook header, `AGENTS.md` and `AGENTS.md.template`                                             |
| D-09 | Apostrophe-in-heredoc root cause confirmed by probe                                                           |
| D-10 | AC-3 amended: unquoted `<<EOF` and `<<<` forms stay blocked as accepted over-blocks                           |
| D-11 | riel#770's three extra forms are the ones its body lists                                                      |
| D-12 | `<<-'EOF'` is relaxed like any quoted heredoc                                                                 |
| D-13 | Strictness triggers inside quoted heredoc bodies are ignored                                                  |
| D-14 | In strict mode heredoc bodies are still read as commands (accepted over-block)                                |
