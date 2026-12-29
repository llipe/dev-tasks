# {{project}} Field Guide

A zero-context visual guide to {{project}} for anyone joining the project: engineer, designer, operator or agent. It explains what {{project}} is, who uses it and how, the runtime architecture, the code layout, the main flows and lifecycles, the permission model, the invariants, the glossary, how the repository is built, current status, and where the docs disagree with each other.

It is a **derived document**. It restates `docs/` and the code; it never decides anything. When it and a source disagree, the source wins, and when a source and the code disagree, the code wins.

**Owner:** `technical-writer` · **Last revision:** {{date}}, against commit `{{commit}}`

<!-- Structure derived from the reference implementation (llipe/riel docs/field-guide/), generalised by the dev-tasks repo-knowledge skill. -->

## Files

| File         | What it is                                                                                                                                    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html` | The guide. One self-contained page: inline CSS, JS, SVG diagram and data. External loads only from the allowed hosts listed under Page rules. |
| `README.md`  | This file: the section-to-source map, the update prompt, the page rules and the changelog.                                                    |

Add a row for every optional page (for example `internals.html`) or asset folder (for example `screens/`) the guide gains.

## View it

Serve this folder, so a reference outside it cannot resolve:

```bash
python3 -m http.server 8080 --directory docs/field-guide
# open http://localhost:8080/
```

Opening `index.html` directly from disk also works.

## When to update

Update the guide when any of these change. The section-to-source map below tells you which part to touch.

- A PRD changes status, or a roadmap row moves (`docs/roadmap.md`).
- A state machine, role, permission, guard or feature flag changes.
- A new deployable, package, module, queue, scheduled job or database appears.
- A "Doc health" finding is fixed in its source document. Remove it from section 11.
- Quarterly, at minimum, so the status section stays honest.

### Section-to-source map

Replace each source with this repository's real paths. When a source does not exist here, name its nearest equivalent or write "not documented yet" and record the gap in section 11.

| #   | Section                    | Read from                                                                                                                                                                      |
| --- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01  | What it is                 | `README.md`, `docs/product.md`                                                                                                                                                 |
| 02  | Users and journey          | `docs/product.md`, `docs/requirements/prd-*.md`, `docs/domain/ubiquitous-language.md`                                                                                          |
| 03  | Architecture (SVG diagram) | `docs/tech.md`, `docs/system-overview.md`, deploy configuration, `docs/runbooks/`                                                                                              |
| 04  | Packages and modules       | `docs/tech.md` package map, workspace manifests (`package.json`, `pnpm-workspace.yaml`, `pyproject.toml`), top-level source folders, `docs/graph/GRAPH_REPORT.md` when present |
| 05  | Flows and lifecycles       | `docs/domain/ubiquitous-language.md`, state machines and request handlers in the code, PRDs                                                                                    |
| 06  | Permissions and security   | auth and guard modules in the code, `docs/tech.md` security section, `docs/api/`                                                                                               |
| 07  | Invariants                 | `docs/product.md`, `docs/tech.md`, `docs/adr/`                                                                                                                                 |
| 08  | Glossary                   | `docs/domain/ubiquitous-language.md`                                                                                                                                           |
| 09  | How it's built             | `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/`, `.kiro/`, `.github/workflows/`, `workstream/`                                                                                |
| 10  | Status                     | `docs/roadmap.md`, open milestones and issues, `workstream/planner-state-*.md`                                                                                                 |
| 11  | Doc health                 | Cross-reading all of the above, each finding with a file and section citation                                                                                                  |
| 12  | Where to read              | `docs/README.md`                                                                                                                                                               |

## How to update

Give an agent (from the repository root) the prompt below. It is written to be pasted as-is; edit the scope line to narrow it.

{{update-prompt}}

### Page rules

These keep every page working from the repository, from a local server and inside a sandboxed viewer. They follow the field-guide contract in the dev-tasks `repo-knowledge` skill.

- **One file per page.** CSS and JS stay inline. External scripts only from `cdnjs.cloudflare.com`, `cdn.jsdelivr.net` or `unpkg.com`, pinned to an exact version. Stylesheets only from Google Fonts (`fonts.googleapis.com`, fonts from `fonts.gstatic.com` or this folder).
- **Theme-aware.** Colours are tokens on `:root`, redefined for dark mode under `prefers-color-scheme`. Images that differ by theme swap between `-light` and `-dark` files.
- **Phone-safe.** Nothing scrolls the page sideways at 390 px. Wide tables, code and SVG scroll inside their own containers.
- **No downloads or print buttons.** Sandboxed viewers block both.
- **English only.** Other languages appear only where the product's own UI is quoted.
- **No `fetch`, XHR, WebSocket or EventSource.** Data a page needs is inlined.
- **Nothing outside this folder.** No `../` or root-absolute paths, no `file:` URLs, no `<base>`. Images only from this folder or `data:`/`blob:` URLs.
- **No storage or cookies.** A theme toggle works without persistence.
- **Files.** Extensions `html`, `css`, `js`, `mjs`, `json`, `svg`, `png`, `jpg`, `jpeg`, `gif`, `webp`, `ico`, `woff`, `woff2`, `txt`, `md`, `yaml`, `yml` only; no `%`, `?`, `#`, `\` or space in names; at most 5 MiB per file.

## Changelog

| Date     | Change                                            |
| -------- | ------------------------------------------------- |
| {{date}} | First version, built against commit `{{commit}}`. |
