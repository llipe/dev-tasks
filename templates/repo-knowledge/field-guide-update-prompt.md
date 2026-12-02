```text
Update the {{project}} Field Guide in docs/field-guide/ to match the current repository.
Scope: full refresh (or: only sections <NN, NN>).

Read docs/field-guide/README.md first: it has the file layout, the section-to-source
map and the page rules. Follow the dev-tasks repo-knowledge skill, procedure
"Refresh a field guide (full or targeted)". Then:

1. Branch. Create a feature branch from the up-to-date default branch. Never work on,
   or push to, the default branch.
2. Find what moved. Run `git log --oneline <last-revision-commit>..HEAD` over the
   sources of the sections in scope, using the "Last revision" commit in the README.
3. Research. Read the sources the map lists for each section in scope (default set):

   | #  | Section                  | Read from                                                     |
   | -- | ------------------------ | ------------------------------------------------------------- |
   | 01 | What it is               | README.md, docs/product.md                                    |
   | 02 | Users and journey        | docs/product.md, PRDs, the ubiquitous-language glossary        |
   | 03 | Architecture (SVG)       | docs/tech.md, docs/system-overview.md, deploy configuration    |
   | 04 | Packages and modules     | docs/tech.md, workspace manifests, docs/graph/GRAPH_REPORT.md  |
   | 05 | Flows and lifecycles     | the glossary, state machines and handlers in the code          |
   | 06 | Permissions and security | auth and guard modules, docs/tech.md security section          |
   | 07 | Invariants               | docs/product.md, docs/tech.md, docs/adr/                       |
   | 08 | Glossary                 | docs/domain/ubiquitous-language.md                             |
   | 09 | How it's built           | AGENTS.md, CLAUDE.md, agent and workflow folders, workstream/  |
   | 10 | Status                   | docs/roadmap.md, open milestones, planner state files          |
   | 11 | Doc health               | cross-reading all of the above, with citations                 |
   | 12 | Where to read            | docs/README.md                                                 |

   For a full refresh, split the reading across parallel subagents by area and have
   each return findings with file:section citations. Spot-check every load-bearing
   claim against the code.
4. Edit in place. Change facts, not the design: keep the token system, the section
   order and names quoted exactly as the code spells them. Update the architecture
   SVG only if a component or a connection changed. Re-check section 11: drop
   findings whose source was fixed and add any new contradiction. Do not delete or
   rename files you did not change.
5. Stamp it. Update the footer #stamp in index.html (date and the commit from
   `git rev-parse --short HEAD`), the "Last revision" line in the README, and add a
   Changelog row that says full or targeted and names the sections changed.
6. Verify. Run the skill's Pre-PR Verification: the static scan, then serve with
   `python3 -m http.server 8080 --directory docs/field-guide` and run the Playwright
   check: no console errors; no sideways scroll at 390 px in light and dark; no
   fetch/XHR; no request outside the folder or the allowed hosts.
7. Deliver. Commit on the feature branch, push that branch, and open a draft PR.
   Report what changed per section, what you could not verify, and any new
   doc-health findings. Never merge.
```
