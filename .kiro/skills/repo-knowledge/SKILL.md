---
name: repo-knowledge
description: "Create and refresh a repository's field guide (docs/field-guide/) under the field-guide contract, and install the dependency-graph workflow (graph.yml), every change delivered as a draft PR. Use as technical-writer when a repository needs a zero-context visual guide, when its guide is stale, or when it should keep docs/graph/ current."
---

# Repository Knowledge (repo-knowledge)

Write and maintain a repository's **field guide**: a zero-context, visual, self-contained HTML guide under `docs/field-guide/` that explains what the repository is, how it is built and where to read further. The guide is a **derived document**. It restates the repository's docs and code and never decides anything: when the guide and a source disagree, the source wins, and when a source and the code disagree, the code wins.

The skill also installs the **dependency-graph workflow**: `graph.yml` keeps `docs/graph/graph.json` and `docs/graph/GRAPH_REPORT.md` current with graphify in code-only mode and proposes every refresh as a pull request (see [Procedure: Install the graph workflow](#procedure-install-the-graph-workflow)).

The contract below is what lets any field guide render in a sandboxed viewer (such as a panel that embeds the guide in an iframe) without special cases. It generalises the page rules of the reference implementation, the field guide in `llipe/riel`.

---

> **RFC 2119 Notice:** The key words **MUST**, **MUST NOT**, **REQUIRED**, **SHALL**, **SHALL NOT**, **SHOULD**, **SHOULD NOT**, **RECOMMENDED**, **MAY**, and **OPTIONAL** in this document are to be interpreted as described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## Ownership

`technical-writer` owns field-guide creation and refresh. Other agents **MAY** report that a guide is stale; they **MUST NOT** edit it.

Every change to a consumer repository made through this skill is delivered as a **draft PR** from a feature branch. Nothing is pushed to the default branch, and nothing is merged by the agent.

## Field-Guide Contract

### Files

| Path                                | Status       | What it is                                                                                                                                                                         |
| ----------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/field-guide/index.html`       | **Required** | The guide's entry page. One self-contained page.                                                                                                                                   |
| `docs/field-guide/README.md`        | **Required** | The maintenance sheet: a section-to-source map, a paste-ready update prompt, the page rules, a "Last revision" stamp (date + commit the guide was built against), and a changelog. |
| `docs/field-guide/<page>.html`      | Optional     | Extra pages, for example `internals.html` (component cards, traced requests, technical glossary). Each one follows the same page rules and is linked from `index.html`.            |
| `docs/field-guide/<folder>/<asset>` | Optional     | Assets the pages load, for example `screens/` with light and dark screenshots as WebP. Assets live under `docs/field-guide/` and nowhere else.                                     |

- The optional pages and assets are any files under `docs/field-guide/`; nothing outside that folder belongs to the guide.
- Every file under `docs/field-guide/` **MUST** use one of these extensions (matched case-insensitively): `html`, `css`, `js`, `mjs`, `json`, `svg`, `png`, `jpg`, `jpeg`, `gif`, `webp`, `ico`, `woff`, `woff2`, `txt`, `md`, `yaml`, `yml`. A viewer refuses any other type, so build helpers (a screenshot cropper, a generator script) live outside the folder, for example under `scripts/field-guide/`.
- File and folder names **MUST NOT** contain `%`, `?`, `#`, `\` or a space. Use lowercase letters, digits, `-`, `_` and `.`.
- Each file **MUST** be at most 5 MiB (5,242,880 bytes), and no path under `docs/field-guide/` may be deeper than 16 segments.

### Page rules

These keep every page working from the repository, from a local server and inside a sandboxed viewer.

- **Self-contained, one file per page.** CSS and JS stay inline in the page (inline CSS and JS, inline SVG diagrams, inline data such as the glossary array). Same-folder assets (images, the guide's own fonts) are allowed.
- **External scripts only from an allowed CDN, pinned to an exact version** in the URL (for example `redoc@2.1.5` on jsDelivr or `/ajax/libs/d3/7.9.0/` on cdnjs). Never `@latest`, a range, a major-only tag, or an unversioned URL.
- **Stylesheets only from Google Fonts.** Every other style is inline. Fonts load from `fonts.gstatic.com` or from font files in the guide's own folder (`woff`, `woff2`), always with system-font fallbacks.
- **Theme tokens with light and dark.** Colours are custom properties on `:root`, redefined for dark mode under `prefers-color-scheme: dark` (and, if the page has a toggle, a `[data-theme="dark"]` selector). Images that differ by theme swap between `-light` and `-dark` files.
- **Phone-safe.** Nothing scrolls the page sideways at 390 px. Wide tables, code and SVG diagrams scroll inside their own containers.
- **No download or print buttons.** Sandboxed viewers block both.
- **English only.** Other languages appear only where the product's own UI is quoted.
- **Images** come from the guide's folder or from `data:` and `blob:` URLs only; never from another host.

### Allowed external hosts

The complete list. No other host is allowed for any request a page makes.

| Host                   | Allowed for                                    |
| ---------------------- | ---------------------------------------------- |
| `cdnjs.cloudflare.com` | Scripts, pinned to an exact version            |
| `cdn.jsdelivr.net`     | Scripts, pinned to an exact version            |
| `unpkg.com`            | Scripts, pinned to an exact version            |
| `fonts.googleapis.com` | Stylesheets (Google Fonts CSS) only            |
| `fonts.gstatic.com`    | Font files referenced by Google Fonts CSS only |

### Panel constraints

A viewer serves the guide under a strict Content Security Policy in a sandbox without same-origin access: `default-src 'none'`, `connect-src 'none'`, `base-uri 'none'`, `form-action 'none'`, and an opaque origin. The rules that follow from it:

- **No `fetch`, no XHR.** A page **MUST NOT** call `fetch`, `XMLHttpRequest` or `navigator.sendBeacon`. `WebSocket` and `EventSource` are blocked too, because `connect-src 'none'` covers every scripted connection. Data a page needs is inlined into the page (a `<script type="application/json">` block or a JS literal), never loaded at run time.
- **No reference outside `docs/field-guide/`.** Every `src`, `href` and CSS `url()` resolves inside the guide's folder or to an allowed host. No `../` path, no root-absolute `/` path, no `file:` URL, and no `<base>` element. A link to the repository's source on GitHub is fine as a plain hyperlink that opens a new tab (`target="_blank" rel="noopener"`); it is a navigation, not a load.
- **No storage or cookies.** In an opaque origin `localStorage`, `sessionStorage` and `document.cookie` throw. A theme toggle **MUST** work without persistence, and any storage access **MUST** be wrapped in `try`/`catch`.
- **No forms that submit.** `form-action 'none'` blocks them.

Known, accepted incompatibility: riel's `api.html` fetches `../api/openapi.yaml`, outside its folder. Under this contract the request is refused and the page shows its own fallback. A new guide **MUST NOT** copy that pattern; inline the data instead.

### Default section set

`index.html` covers these twelve sections, in this order, unless the repository's README map says otherwise. Each section is written from the sources the map names.

| #   | Section                  | What it answers                                                             |
| --- | ------------------------ | --------------------------------------------------------------------------- |
| 01  | What it is               | What the repository does, for whom, and what it deliberately does not do    |
| 02  | Users and journey        | Who uses it and the main path through it, step by step                      |
| 03  | Architecture             | Runtime components and how they talk, as one inline SVG diagram             |
| 04  | Packages and modules     | The code layout: packages, modules, their boundaries and dependencies       |
| 05  | Flows and lifecycles     | Key requests and state machines, with states named exactly as the code does |
| 06  | Permissions and security | Roles, guards, secrets handling and trust boundaries                        |
| 07  | Invariants               | Rules that must always hold                                                 |
| 08  | Glossary                 | Domain terms and their definitions                                          |
| 09  | How it's built           | The workflow, agents, CI and release path that produce the code             |
| 10  | Status                   | What is done, in flight and next                                            |
| 11  | Doc health               | Contradictions and gaps found between sources, each with a citation         |
| 12  | Where to read            | The documents to open next, by question                                     |

Optional additions: `internals.html` for engineers and agents, and `screens/` for product screenshots.

## Starter Kit

These templates ship in the dev-tasks package:

| Template                                                       | Becomes                                                                                 |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `templates/repo-knowledge/field-guide-README.md`               | `docs/field-guide/README.md`, with its `{{…}}` placeholders filled                      |
| `templates/repo-knowledge/field-guide-update-prompt.md`        | The text that replaces `{{update-prompt}}` in that README                               |
| `templates/workflows/graph.yml`                                | `.github/workflows/graph.yml`, the dependency-graph workflow                            |
| `templates/repo-knowledge/graphifyignore`                      | `.graphifyignore`, only when the repository has none                                    |
| `templates/repo-knowledge/runbook-refresh-dependency-graph.md` | `docs/runbooks/runbook-refresh-dependency-graph.md`, the runbook for the graph workflow |

Read them from the installed package (`node_modules/@llipe.com/dev-tasks/templates/repo-knowledge/`, or the same path under `npm root -g` for a global install), or from the `llipe/dev-tasks` repository at the tag of the version recorded in `.dev-tasks/manifest.json`. `dev-tasks install` does not copy them into the consumer repository, never writes under `docs/field-guide/`, and never installs `graph.yml`; the procedures below do, in a draft PR.

## Procedure: Create a field guide

Use when `docs/field-guide/index.html` does not exist. If it exists, use the refresh procedure instead; never overwrite an existing guide from the templates.

1. **Branch.** Update the default branch, then create a feature branch named per `github-ops` (for example `git switch -c chore/<issue-number>-field-guide-create`). All edits happen on that branch.
2. **Read the starter kit and the sources.** Read both templates. For each of the twelve sections, read the sources the template's section-to-source map names; when a source does not exist in this repository, find its nearest equivalent (or mark the section "not documented yet" and record that in section 11). Spot-check every load-bearing claim against the code and keep a `file:line` or `file:section` citation for it.
3. **Scaffold the folder.** Run `mkdir -p docs/field-guide`, which also creates `docs/` in a repository with no `docs/` folder. Copy `field-guide-README.md` to `docs/field-guide/README.md`, fill every `{{…}}` placeholder, replace the `{{update-prompt}}` line with the fenced text of `field-guide-update-prompt.md` (its placeholders filled the same way), and adjust the section-to-source map to this repository's real paths.
4. **Write the pages.** Write `docs/field-guide/index.html` with the twelve default sections under the page rules and panel constraints above. Add `internals.html` or `screens/` only when they earn their place. Keep diagram labels clear of boxes, and quote state and role names exactly as the code spells them.
5. **Stamp it.** Put a footer stamp in `index.html` (element `#stamp`: guide date and the commit it was built against, from `git rev-parse --short HEAD` on the default branch), set the README's "Last revision" line to the same date and commit, and add the first Changelog row.
6. **Link it.** When `docs/README.md` exists, add a row or line that links `docs/field-guide/`.
7. **Verify (mandatory).** Run the [Pre-PR Verification](#pre-pr-verification): local serve + Playwright; no console errors; no sideways scroll at 390 px; no `fetch`/XHR; no out-of-folder reference; plus the static scan. Fix every failure and re-run. Do not open the PR until every check passes.
8. **Open a draft PR.** Commit with a Conventional Commit (`docs(field-guide): create field guide (#<issue-number>)`), push the feature branch (`git push -u origin HEAD`), and open a draft PR against the default branch with `gh pr create --draft --base <default-branch> --title "docs(field-guide): create field guide" --body-file <file>`. The body lists the sections written, every claim that could not be verified, the doc-health findings, and the verification result. Never push to the default branch and never merge; a human reviews and merges.

## Procedure: Refresh a field guide (full or targeted)

Use when `docs/field-guide/index.html` exists. A **full** refresh re-derives every section; a **targeted** refresh changes only the sections it names (by number, for example "05, 07").

1. **Branch.** Update the default branch, then create a feature branch named per `github-ops` (for example `git switch -c chore/<issue-number>-field-guide-refresh`). All edits happen on that branch.
2. **Read the guide's own README first.** Its section-to-source map, update prompt and page rules describe this guide; where they are stricter than this contract they win, and where they conflict with it this contract wins. Decide the scope: full, or targeted, and if targeted, name which sections change before editing anything.
3. **Find what moved.** Read the "Last revision" stamp's commit and list what changed since: `git log --oneline <stamp-commit>..HEAD -- <sources of the sections in scope>`. A source that changed decides which sections need work.
4. **Research.** Read the sources for each section in scope and spot-check load-bearing claims against the code, keeping citations. For a full refresh, split the reading across parallel workers by area and merge their findings.
5. **Edit in place.** Change facts, not the design: keep the token system, the section order and the names as the code spells them. Update a diagram only when a component or a connection changed. Re-check section 11 (Doc health): drop findings whose source was fixed and add new ones. Never regenerate the guide from the templates, never delete or rename a file you did not change, and leave unrelated files under `docs/field-guide/` untouched.
6. **Bring old patterns into the contract.** If a page still uses a pattern the contract forbids (a `fetch`, a `../` reference, an unpinned CDN), fix it when it is in scope; otherwise record it in the PR body and in section 11.
7. **Stamp it.** Update the footer `#stamp` in `index.html`, the README's "Last revision" line (date + commit the refresh was built against), and add a Changelog row that says full or targeted and names the sections changed.
8. **Verify (mandatory).** Run the [Pre-PR Verification](#pre-pr-verification): local serve + Playwright; no console errors; no sideways scroll at 390 px; no `fetch`/XHR; no out-of-folder reference; plus the static scan. Fix every failure and re-run. Do not open the PR until every check passes.
9. **Open a draft PR.** Commit with a Conventional Commit (`docs(field-guide): refresh field guide (#<issue-number>)`), push the feature branch (`git push -u origin HEAD`), and open a draft PR against the default branch with `gh pr create --draft --base <default-branch> --title "docs(field-guide): refresh field guide" --body-file <file>`. The body says full or targeted, names the sections changed, and lists unverified claims, doc-health changes and the verification result. Never push to the default branch and never merge; a human reviews and merges.

## Pre-PR Verification

Mandatory in both procedures, before the PR step. A failure blocks the PR until it is fixed.

**1. Static scan** (from the repository root; each command prints nothing when the guide conforms):

```bash
# No scripted network access.
grep -rnE 'fetch\(|XMLHttpRequest|sendBeacon|new WebSocket|new EventSource' docs/field-guide
# No out-of-folder references: ../ paths, root-absolute paths, file: URLs, <base>.
grep -rnE '\.\./|(src|href)=["'"'"']/[^/]|url\(["'"'"']?/[^/]|file:|<base[ >]' docs/field-guide --include='*.html' --include='*.css' --include='*.js' --include='*.mjs' --include='*.svg'
# Extensions outside the allowlist.
find docs/field-guide -type f ! -iregex '.*\.\(html\|css\|js\|mjs\|json\|svg\|png\|jpg\|jpeg\|gif\|webp\|ico\|woff\|woff2\|txt\|md\|yaml\|yml\)'
# Names with forbidden characters, and files over 5 MiB.
find docs/field-guide -name '*[%?#\\ ]*'
find docs/field-guide -type f -size +5120k
```

Then check by reading that every external `<script src>` names an allowed host with an exact version, that every stylesheet comes from `fonts.googleapis.com`, and that there is no download or print control.

**2. Local serve + Playwright.** Serve the guide's folder itself, so a reference outside it cannot resolve:

```bash
python3 -m http.server 8080 --directory docs/field-guide
```

Then run this check from a scratch directory outside the repository (it needs the `playwright` package and a Chromium browser), passing every page of the guide:

```js
// verify-field-guide.mjs — usage: node verify-field-guide.mjs index.html internals.html
import { chromium } from "playwright";

const BASE = "http://localhost:8080/";
const ALLOWED = new Set([
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "unpkg.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
]);
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ["index.html"];
const failures = [];
const browser = await chromium.launch();

for (const colorScheme of ["light", "dark"]) {
  const context = await browser.newContext({ colorScheme });
  for (const name of pages) {
    const where = `${colorScheme} ${name}`;
    const page = await context.newPage();
    page.on(
      "console",
      (m) => m.type() === "error" && failures.push(`${where}: console error: ${m.text()}`),
    );
    page.on("pageerror", (e) => failures.push(`${where}: uncaught error: ${e.message}`));
    page.on("websocket", (ws) => failures.push(`${where}: WebSocket to ${ws.url()}`));
    page.on("request", (r) => {
      if (["fetch", "xhr", "eventsource", "websocket"].includes(r.resourceType())) {
        failures.push(`${where}: ${r.resourceType()} request to ${r.url()}`);
      }
      const url = new URL(r.url());
      if (["data:", "blob:"].includes(url.protocol) || url.origin === new URL(BASE).origin) return;
      if (!ALLOWED.has(url.hostname))
        failures.push(`${where}: request to non-allowed host ${url.hostname}`);
    });
    page.on(
      "response",
      (r) => r.status() >= 400 && failures.push(`${where}: HTTP ${r.status()} for ${r.url()}`),
    );

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(BASE + name, { waitUntil: "networkidle" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "networkidle" });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (overflow > 0) failures.push(`${where}: scrolls sideways at 390 px by ${overflow} px`);
    await page.close();
  }
  await context.close();
}
await browser.close();

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`field guide verified: ${pages.join(", ")}`);
```

The check passes when it prints `field guide verified`: no console errors, no sideways scroll at 390 px in either theme, no `fetch`/XHR or other scripted connection, no request to a host outside the allowed list, and no failed load (an out-of-folder reference shows up as a 404 here and as a hit in the static scan). Also look at one 390 px screenshot of the architecture diagram and of any screens section.

A guide **MAY** additionally be served with the viewer's exact CSP header set to catch storage use and sandbox-only failures; the local serve above is the required minimum.

**3. Record the result** in the PR body: the pages checked, the command output, and anything checked by reading only.

## Procedure: Install the graph workflow

Use when a repository should keep a dependency graph of its code in `docs/graph/`. The workflow runs graphify `0.9.120` in code-only mode with `GRAPHIFY_BACKEND=none`: no LLM, no secret. It opens or updates one PR titled `chore(graph): refresh dependency graph` from the branch `chore/graph-refresh`, only when `docs/graph/graph.json` changed, and never pushes to the default branch. How a run decides is described in the runbook this procedure installs.

1. **Branch.** Update the default branch, then create a feature branch named per `github-ops` (for example `git switch -c chore/<issue-number>-graph-workflow`). Read the default branch name with `gh api repos/<owner>/<repo> --jq .default_branch`.
2. **Copy the workflow.** Copy `templates/workflows/graph.yml` from the installed package (see [Starter Kit](#starter-kit)) to `.github/workflows/graph.yml`. If the default branch is not `main`, change `on.push.branches` to name it; change nothing else. If `.github/workflows/graph.yml` already exists, do not overwrite it: compare it with the template and propose the differences in the PR body instead.
3. **Write `.graphifyignore` only when absent.** If the repository has no `.graphifyignore`, copy `templates/repo-knowledge/graphifyignore` to `.graphifyignore`. An existing `.graphifyignore` is the repository's and stays byte-unchanged. (The workflow writes the same default on its first run when the file is missing, so a repository that deletes it later gets the default back.)
4. **Ignore graphify's work folder.** Add `graphify-out/` to `.gitignore` unless a line already covers it: `grep -qxF 'graphify-out/' .gitignore 2>/dev/null || printf '\ngraphify-out/\n' >> .gitignore`.
5. **Add the consumer runbook.** Copy `templates/repo-knowledge/runbook-refresh-dependency-graph.md` to `docs/runbooks/runbook-refresh-dependency-graph.md` (run `mkdir -p docs/runbooks` first), keeping that exact name, which matches the dev-tasks runbook name rule. Set its `last_verified` to today. Add a row for it to `docs/runbooks/README.md`; if the index does not exist, create it from `templates/runbooks/README.md`. If a runbook with that name already exists, update it rather than adding a second one.
6. **Check before the PR.** Run `actionlint .github/workflows/graph.yml` when `actionlint` is available. Reproduce one run locally as the runbook's "Reproduce a run locally" section shows, and record in the PR body the node and link counts, `graph.schema_version` (must be `1`) and the size of `graphify-out/graph.json`. If it is over 15 MiB, extend `.graphifyignore` first. Do not commit `graphify-out/` or `docs/graph/`; the workflow proposes the graph itself.
7. **Open a draft PR.** Commit with a Conventional Commit (`ci(graph): install dependency graph workflow (#<issue-number>)`), push the feature branch (`git push -u origin HEAD`), and open a draft PR against the default branch with `gh pr create --draft --base <default-branch> --title "ci(graph): install dependency graph workflow" --body-file <file>`. The body lists the files added, the local run result, and the prerequisite a repository admin must set by hand: Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests" on (the agent never changes repository settings). It also states the post-merge check: run `gh workflow run graph.yml --ref <default-branch>` and expect exactly one graph PR, then run it again and expect none. Never push to the default branch and never merge; a human reviews and merges.
