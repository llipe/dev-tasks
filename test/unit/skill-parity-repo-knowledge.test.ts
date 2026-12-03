/**
 * Structural and content checks for the `repo-knowledge` skill (S-216,
 * issue #364): the field-guide contract, the two field-guide procedures,
 * the pre-PR verification step, the starter-kit templates and the bundle
 * manifest entries.
 *
 * Test-plan cases: TC-216-01 … TC-216-13 (L1). The install-side cases
 * (TC-216-14, TC-216-15) live in test/integration/install-parity.test.ts.
 */

import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it, expect } from "vitest";

const ROOT = resolve(__dirname, "../..");

const SKILL = "repo-knowledge";

const SKILL_PATHS = [
  `.claude/skills/${SKILL}/SKILL.md`,
  `.github/skills/${SKILL}/SKILL.md`,
  `.kiro/skills/${SKILL}/SKILL.md`,
] as const;

const TEMPLATE_README = "templates/repo-knowledge/field-guide-README.md";
const TEMPLATE_PROMPT = "templates/repo-knowledge/field-guide-update-prompt.md";

/** The D-27 default section set, in order. Each entry is a regex over the section name. */
const DEFAULT_SECTIONS: readonly RegExp[] = [
  /what it is/i,
  /users and journey/i,
  /architecture/i,
  /packages (and|&) modules/i,
  /flows and lifecycles/i,
  /permissions (and|&) security/i,
  /invariants/i,
  /glossary/i,
  /how it'?s built/i,
  /status/i,
  /doc health/i,
  /where to read/i,
];

/** The D-23 CSP host set (CT-01): script CDNs plus Google Fonts. */
const CSP_HOSTS = [
  "cdn.jsdelivr.net",
  "cdnjs.cloudflare.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "unpkg.com",
] as const;

function read(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf-8");
}

function normaliseEol(content: string): string {
  return content.replace(/\r\n/g, "\n");
}

function stripFrontmatter(content: string): string {
  const normalised = normaliseEol(content);
  const match = normalised.match(/^---\n[\s\S]*?\n---\n/);
  return (match ? normalised.slice(match[0].length) : normalised).trim();
}

function frontmatter(content: string): string {
  const match = normaliseEol(content).match(/^---\n([\s\S]*?)\n---\n/);
  return match ? match[1] : "";
}

/**
 * Compare the bodies of several skill copies. Returns null when identical,
 * otherwise a message naming the drifting file and its first differing line
 * (1-based, counted in the body after frontmatter).
 */
function compareSkillBodies(files: ReadonlyArray<{ path: string; content: string }>) {
  const [reference, ...others] = files.map((f) => ({
    path: f.path,
    lines: stripFrontmatter(f.content).split("\n"),
  }));
  for (const other of others) {
    const length = Math.max(reference.lines.length, other.lines.length);
    for (let i = 0; i < length; i++) {
      if (reference.lines[i] !== other.lines[i]) {
        return `${other.path} drifts from ${reference.path} at body line ${i + 1}: ${JSON.stringify(
          other.lines[i] ?? "<missing>",
        )}`;
      }
    }
  }
  return null;
}

/** Return the text of a `## ` section whose heading matches, up to the next `## ` heading. */
function section(content: string, heading: string): string {
  const lines = content.split("\n");
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start === -1) return "";
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

/** Top-level numbered steps (`1. `, `2. ` …) at column 0 of a section, in order. */
function numberedSteps(text: string): string[] {
  const steps: string[] = [];
  let current: string[] | null = null;
  for (const line of text.split("\n")) {
    if (/^\d+\. /.test(line)) {
      if (current) steps.push(current.join("\n"));
      current = [line];
    } else if (current) {
      if (/^#{2,3} /.test(line)) {
        steps.push(current.join("\n"));
        current = null;
      } else {
        current.push(line);
      }
    }
  }
  if (current) steps.push(current.join("\n"));
  return steps;
}

const CREATE = "## Procedure: Create a field guide";
const REFRESH = "## Procedure: Refresh a field guide (full or targeted)";
const PROCEDURES = [CREATE, REFRESH] as const;

// ---- TC-216-01, TC-216-03: presence, parity, frontmatter ----

describe(`${SKILL} skill — presence and parity (TC-216-01, TC-216-03)`, () => {
  for (const relPath of SKILL_PATHS) {
    it(`exists at ${relPath}`, () => {
      expect(existsSync(resolve(ROOT, relPath)), `missing required file: ${relPath}`).toBe(true);
    });

    it(`${relPath} frontmatter names the skill and describes it`, () => {
      const fm = frontmatter(read(relPath));
      expect(fm).toMatch(/^name: repo-knowledge$/m);
      const description = fm.match(/^description: (.+)$/m);
      expect(description, `${relPath} has no description`).not.toBeNull();
      expect(description![1].replace(/["']/g, "").trim().length).toBeGreaterThan(20);
    });
  }

  it("all three trees have byte-identical bodies (frontmatter stripped, EOL normalised)", () => {
    const drift = compareSkillBodies(SKILL_PATHS.map((p) => ({ path: p, content: read(p) })));
    expect(drift).toBeNull();
  });
});

// ---- TC-216-02: the comparator can fail ----

describe("parity comparator — negative (TC-216-02)", () => {
  it("reports the drifting file and its first differing line", () => {
    const dir = mkdtempSync(join(tmpdir(), "repo-knowledge-parity-"));
    try {
      const body = "# Title\n\nLine A\nLine B\nLine C\n";
      const fm = "---\nname: repo-knowledge\ndescription: x\n---\n";
      const files = [
        { path: ".claude/skills/repo-knowledge/SKILL.md", content: fm + body },
        { path: ".github/skills/repo-knowledge/SKILL.md", content: fm + body },
        {
          path: ".kiro/skills/repo-knowledge/SKILL.md",
          content: fm + body.replace("Line B", "Line B (edited)"),
        },
      ];
      for (const f of files) writeFileSync(join(dir, f.path.replace(/\//g, "_")), f.content);
      const report = compareSkillBodies(files);
      expect(report).not.toBeNull();
      expect(report).toContain(".kiro/skills/repo-knowledge/SKILL.md");
      expect(report).toContain("body line 4");
      expect(report).toContain("Line B (edited)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("treats CRLF and LF copies as identical", () => {
    const body = "# Title\n\nLine A\n";
    expect(
      compareSkillBodies([
        { path: "a", content: body },
        { path: "b", content: body.replace(/\n/g, "\r\n") },
      ]),
    ).toBeNull();
  });
});

// ---- TC-216-04 … TC-216-07: the field-guide contract ----

describe(`${SKILL} skill — field-guide contract (TC-216-04 … TC-216-07)`, () => {
  const content = existsSync(resolve(ROOT, SKILL_PATHS[0])) ? read(SKILL_PATHS[0]) : "";
  const contract = section(content, "## Field-Guide Contract");

  it("has a Field-Guide Contract section", () => {
    expect(contract.length).toBeGreaterThan(0);
  });

  it("TC-216-04: names the required index, optional pages and assets, and the README parts", () => {
    expect(contract).toContain("`docs/field-guide/index.html`");
    expect(contract).toMatch(/optional[^\n]*(pages|page)[^\n]*assets|optional[^\n]*assets/i);
    expect(contract).toContain("`docs/field-guide/README.md`");
    expect(contract).toMatch(/section-to-source map/i);
    expect(contract).toMatch(/paste-ready update prompt/i);
    expect(contract).toMatch(/"Last revision" stamp[^\n]*date[^\n]*commit/i);
  });

  it("TC-216-05: states every page rule", () => {
    expect(contract).toMatch(/self-contained/i);
    expect(contract).toMatch(/inline CSS and JS|inline CSS\/JS/i);
    expect(contract).toMatch(/pinned to an exact version/i);
    expect(contract).toMatch(/stylesheets only from Google Fonts/i);
    expect(contract).toMatch(/theme tokens/i);
    expect(contract).toContain("prefers-color-scheme");
    expect(contract).toMatch(/390 px/);
    expect(contract).toMatch(/sideways/i);
    expect(contract).toMatch(/no download or print buttons/i);
    expect(contract).toMatch(/English only/i);
  });

  it("TC-216-06: forbids fetch, XHR, WebSocket and EventSource, and out-of-folder references", () => {
    expect(contract).toMatch(/no `fetch`/i);
    expect(contract).toContain("XMLHttpRequest");
    expect(contract).toContain("WebSocket");
    expect(contract).toContain("EventSource");
    expect(contract).toContain("connect-src 'none'");
    expect(contract).toMatch(/no reference outside `docs\/field-guide\/`/i);
    expect(contract).toContain("`../`");
    expect(contract).toContain("api.html");
  });

  it("TC-216-07: the allowed-host set equals the D-23 CSP host set exactly", () => {
    const hostsSection = contract
      .split(/^### /m)
      .find((s) => s.startsWith("Allowed external hosts"));
    expect(hostsSection, "no '### Allowed external hosts' subsection").toBeDefined();
    const hosts = new Set(
      [...hostsSection!.matchAll(/`([a-z0-9-]+(?:\.[a-z0-9-]+)+)`/g)]
        .map((m) => m[1])
        .filter((h) => /\.(com|net|org|io|dev)$/.test(h)),
    );
    expect([...hosts].sort()).toEqual([...CSP_HOSTS]);
  });

  it("CT-01: every file type the contract allows is in the D-23 extension allowlist", () => {
    for (const ext of [
      "html",
      "css",
      "js",
      "mjs",
      "json",
      "svg",
      "png",
      "jpg",
      "jpeg",
      "gif",
      "webp",
      "ico",
      "woff",
      "woff2",
      "txt",
      "md",
      "yaml",
      "yml",
    ]) {
      expect(contract, `extension ${ext} missing from the contract`).toContain(`\`${ext}\``);
    }
    expect(contract).toMatch(/`%`, `\?`, `#`, `\\`/);
  });
});

// ---- TC-216-10 … TC-216-12: procedures ----

describe(`${SKILL} skill — procedures (TC-216-10 … TC-216-12)`, () => {
  const content = existsSync(resolve(ROOT, SKILL_PATHS[0])) ? read(SKILL_PATHS[0]) : "";

  for (const heading of PROCEDURES) {
    const body = section(content, heading);
    const steps = numberedSteps(body);

    it(`${heading}: exists with numbered steps`, () => {
      expect(body.length, `missing section ${heading}`).toBeGreaterThan(0);
      expect(steps.length).toBeGreaterThanOrEqual(4);
    });

    it(`${heading}: the first step creates a feature branch (TC-216-11)`, () => {
      expect(steps[0] ?? "").toMatch(/branch/i);
      expect(steps[0] ?? "").toMatch(/git switch -c|git checkout -b/);
    });

    it(`${heading}: the final step opens a draft PR (TC-216-10)`, () => {
      const last = steps[steps.length - 1] ?? "";
      expect(last).toMatch(/draft PR/i);
      expect(last).toContain("gh pr create --draft");
    });

    it(`${heading}: a mandatory verification step precedes the PR step (TC-216-12)`, () => {
      const verifyIndex = steps.findIndex((s) => /\*\*Verify \(mandatory\)/.test(s));
      expect(verifyIndex, "no '**Verify (mandatory)' step").toBeGreaterThanOrEqual(0);
      expect(verifyIndex).toBeLessThan(steps.length - 1);
      const verify = steps[verifyIndex];
      expect(verify).toMatch(/local serve/i);
      expect(verify).toMatch(/Playwright/);
      expect(verify).toMatch(/no console errors/i);
      expect(verify).toMatch(/no sideways scroll at 390 px/i);
      expect(verify).toMatch(/no `fetch`\/XHR/);
      expect(verify).toMatch(/no out-of-folder reference/i);
    });
  }

  it("refresh updates the Last revision stamp and names the sections a targeted refresh changes", () => {
    const body = section(content, REFRESH);
    expect(body).toMatch(/"Last revision"/);
    expect(body).toMatch(/targeted/i);
    expect(body).toMatch(/name[s]? (the|which) sections/i);
  });

  it("create handles a repository with no docs/ folder, and refresh never deletes unrelated files", () => {
    expect(section(content, CREATE)).toMatch(/no `docs\/` folder/i);
    expect(section(content, REFRESH)).toMatch(/in place/i);
    expect(section(content, REFRESH)).toMatch(/unrelated files/i);
  });

  it("has a Pre-PR Verification section with a runnable Playwright check", () => {
    const verification = section(content, "## Pre-PR Verification");
    expect(verification).toContain("python3 -m http.server");
    expect(verification).toContain("--directory docs/field-guide");
    expect(verification).toContain("setViewportSize({ width: 390");
    expect(verification).toMatch(/scrollWidth/);
    expect(verification).toMatch(/resourceType\(\)/);
  });
});

// ---- TC-216-11: no direct push to a default branch ----

describe(`${SKILL} skill — never a direct push (TC-216-11)`, () => {
  for (const relPath of SKILL_PATHS) {
    it(`${relPath} carries no default-branch push`, () => {
      const content = existsSync(resolve(ROOT, relPath)) ? read(relPath) : "";
      expect(content).not.toMatch(/git push[^\n`]*\b(main|master)\b/);
      expect(content).not.toMatch(/HEAD:(main|master)/);
      expect(content).not.toMatch(/git push[^\n`]*--force/);
    });
  }
});

// ---- TC-216-08, TC-216-09: templates ----

describe("repo-knowledge templates (TC-216-08, TC-216-09)", () => {
  for (const relPath of [TEMPLATE_README, TEMPLATE_PROMPT]) {
    it(`${relPath} exists`, () => {
      expect(existsSync(resolve(ROOT, relPath)), `missing ${relPath}`).toBe(true);
    });

    it(`${relPath} carries the 12 default sections in order, each with a source`, () => {
      const content = existsSync(resolve(ROOT, relPath)) ? read(relPath) : "";
      const rows = content
        .split("\n")
        .filter((l) => /^\s*\| *(0[1-9]|1[0-2]) *\|/.test(l))
        .map((l) => l.split("|").map((c) => c.trim()));
      expect(rows.map((r) => r[1])).toEqual([
        "01",
        "02",
        "03",
        "04",
        "05",
        "06",
        "07",
        "08",
        "09",
        "10",
        "11",
        "12",
      ]);
      rows.forEach((row, i) => {
        expect(row[2], `row ${row[1]} section name`).toMatch(DEFAULT_SECTIONS[i]);
        expect(row[3]?.length ?? 0, `row ${row[1]} has no source`).toBeGreaterThan(3);
      });
    });

    it(`${relPath} has no riel-specific content and no unfilled TODO/XXX`, () => {
      const content = existsSync(resolve(ROOT, relPath)) ? read(relPath) : "";
      const rielMentions = content
        .split("\n")
        .filter((l) => /\briel\b/i.test(l) && !/derived from|reference implementation/i.test(l));
      expect(rielMentions).toEqual([]);
      expect(content).not.toMatch(/\bTODO\b|\bXXX\b/);
      for (const rielOnly of ["apps/core-api", "build-screens.py", "Constancia", "openapi.yaml"]) {
        expect(content).not.toContain(rielOnly);
      }
    });
  }

  it("the README template carries the Last revision stamp line and the update-prompt slot", () => {
    const content = existsSync(resolve(ROOT, TEMPLATE_README)) ? read(TEMPLATE_README) : "";
    expect(content).toMatch(/\*\*Last revision:\*\* \{\{date\}\}, against commit `\{\{commit\}\}`/);
    expect(content).toContain("{{update-prompt}}");
    expect(content).toMatch(/### Page rules/);
  });
});

// ---- TC-216-13: bundle manifest ----

describe("bundle-manifest.json ships the skill and templates (TC-216-13)", () => {
  const manifest = JSON.parse(read("bundle-manifest.json")) as {
    managed_paths: Array<{ path: string; pattern: string; recursive: boolean }>;
  };

  /** Minimal glob for the manifest's `*` / `*\/SKILL.md` patterns. */
  function covered(relPath: string): boolean {
    return manifest.managed_paths.some((entry) => {
      if (!relPath.startsWith(`${entry.path}/`)) return false;
      const rest = relPath.slice(entry.path.length + 1);
      const pattern = new RegExp(
        `^${entry.pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+")}$`,
      );
      return pattern.test(rest) || (entry.recursive && entry.pattern === "*");
    });
  }

  for (const relPath of [...SKILL_PATHS, TEMPLATE_README, TEMPLATE_PROMPT]) {
    it(`${relPath} is covered by a managed_paths entry`, () => {
      expect(covered(relPath), `${relPath} not covered by bundle-manifest.json`).toBe(true);
    });
  }

  it("lists templates/repo-knowledge as its own managed path", () => {
    expect(manifest.managed_paths.map((p) => p.path)).toContain("templates/repo-knowledge");
  });
});

// ---- TC-217-21: "Install the graph workflow" procedure (S-217, issue #365) ----

const INSTALL_GRAPH = "## Procedure: Install the graph workflow";

describe(`${SKILL} skill — Install the graph workflow (TC-217-21, S-217)`, () => {
  for (const relPath of SKILL_PATHS) {
    describe(relPath, () => {
      const body = () => section(normaliseEol(read(relPath)), INSTALL_GRAPH);

      it("has the procedure", () => {
        expect(body(), `${relPath} lacks '${INSTALL_GRAPH}'`).not.toBe("");
      });

      it("copies graph.yml into .github/workflows/ and writes .graphifyignore from the template", () => {
        expect(body()).toContain("templates/workflows/graph.yml");
        expect(body()).toContain(".github/workflows/graph.yml");
        expect(body()).toContain("templates/repo-knowledge/graphifyignore");
        expect(body()).toMatch(/`\.graphifyignore`/);
      });

      it("adds graphify-out/ to .gitignore", () => {
        expect(body()).toMatch(/`graphify-out\/`[^\n]*`\.gitignore`/);
      });

      it("adds the consumer runbook under the dev-tasks runbook name (DF-01)", () => {
        expect(body()).toContain("docs/runbooks/runbook-refresh-dependency-graph.md");
      });

      it("names the Actions PR setting prerequisite", () => {
        expect(body()).toContain("Allow GitHub Actions to create and approve pull requests");
      });

      it("ends in a draft PR, never a default-branch push", () => {
        const steps = numberedSteps(body());
        expect(steps.length).toBeGreaterThan(2);
        const last = steps[steps.length - 1];
        expect(last).toMatch(/gh pr create --draft\b/);
        expect(last).toMatch(/Never push to the default branch/);
      });
    });
  }
});
