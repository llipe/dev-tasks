/**
 * Issue #391: `scripts/release.sh` and the hand-written `## [Unreleased]`
 * section of `CHANGELOG.md`.
 *
 * Every test copies the script into a temporary repository whose `origin` is a
 * local bare repository, and runs the copy. The script resolves its repository
 * from its own location, so the copy can only commit, tag and push there. The
 * real repository is never tagged.
 */
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const TODAY = new Date();
const DATE = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, "0")}-${String(TODAY.getDate()).padStart(2, "0")}`;

const HEADER =
  "# Changelog\n\nAll notable changes to this project will be documented in this file.\n\n";
const OLD_ENTRY = "## [0.18.0] - 2026-11-17\n\n### Added\n\n- feat: an earlier feature (#1)\n";

interface Fixture {
  /** CHANGELOG.md at the commit to release. */
  changelog: string;
  /** package.json version at the commit to release. */
  version: string;
  /** Tag on the first commit, e.g. `v0.18.0`. */
  prevTag: string;
  /** Raw package.json text; overrides `version` when given. */
  packageJson?: string;
}

interface Repo {
  dir: string;
  remote: string;
  env: NodeJS.ProcessEnv;
}

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(repo: Pick<Repo, "dir" | "env">, ...args: string[]): string {
  const res = spawnSync("git", args, { cwd: repo.dir, env: repo.env, encoding: "utf-8" }); // NOSONAR: test-only temp repository
  if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr}`);
  return res.stdout.trim();
}

function makeRepo(fixture: Fixture): Repo {
  const base = mkdtempSync(join(tmpdir(), "release-script-"));
  created.push(base);
  const dir = join(base, "repo");
  const remote = join(base, "origin.git");
  const bin = join(base, "bin");
  mkdirSync(join(dir, "scripts"), { recursive: true });
  mkdirSync(bin);
  // `gh` must not reach the network: the stub fails, so the script reads no PR data.
  writeFileSync(join(bin, "gh"), "#!/usr/bin/env bash\nexit 1\n");
  chmodSync(join(bin, "gh"), 0o755);

  const env: NodeJS.ProcessEnv = {
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    HOME: base,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
  const repo: Repo = { dir, remote, env };

  spawnSync("git", ["init", "--bare", "-q", "-b", "main", remote], { env }); // NOSONAR: test-only temp repository
  git(repo, "init", "-q", "-b", "main");
  git(repo, "remote", "add", "origin", remote);

  cpSync(join(ROOT, "scripts/release.sh"), join(dir, "scripts/release.sh"));
  writeFileSync(join(dir, "scripts/format.sh"), "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(join(dir, "scripts/release.sh"), 0o755);
  chmodSync(join(dir, "scripts/format.sh"), 0o755);

  const pkg = (version: string): string =>
    JSON.stringify({ name: "fixture", version }, null, 2) + "\n";
  writeFileSync(join(dir, "CHANGELOG.md"), HEADER + OLD_ENTRY);
  writeFileSync(join(dir, "package.json"), pkg(fixture.prevTag.replace(/^v/, "")));
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "chore: initial");
  git(repo, "tag", "-a", fixture.prevTag, "-m", `Release ${fixture.prevTag}`);

  writeFileSync(join(dir, "CHANGELOG.md"), fixture.changelog);
  writeFileSync(join(dir, "package.json"), fixture.packageJson ?? pkg(fixture.version));
  writeFileSync(join(dir, "feature.txt"), "a feature\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "feat: a new feature (#2)");
  git(repo, "push", "-q", "origin", "main", fixture.prevTag);
  return repo;
}

function release(repo: Repo, increment: string): { status: number; out: string } {
  const res = spawnSync("bash", ["scripts/release.sh", increment], {
    cwd: repo.dir,
    env: repo.env,
    encoding: "utf-8",
  }); // NOSONAR: runs the copied script in a temp repository
  return { status: res.status ?? -1, out: `${res.stdout}\n${res.stderr}` };
}

function read(repo: Repo, file: string): string {
  return readFileSync(join(repo.dir, file), "utf-8");
}

function remoteTags(repo: Repo): string[] {
  return git({ dir: repo.remote, env: repo.env }, "tag", "-l").split("\n").filter(Boolean);
}

/** Asserts the script stopped and left the repository and its remote untouched. */
function expectUntouched(
  repo: Repo,
  before: string,
  result: { status: number; out: string },
): void {
  expect(result.status, result.out).not.toBe(0);
  expect(git(repo, "rev-parse", "HEAD")).toBe(before);
  expect(git(repo, "status", "--porcelain")).toBe("");
  expect(git(repo, "tag", "-l")).toBe("v0.18.0");
  expect(remoteTags(repo)).toEqual(["v0.18.0"]);
}

const UNRELEASED_WITH_ENTRIES =
  "## [Unreleased]\n\n### Added\n\n- feat: a new feature, written by hand with its detail (#2)\n\n### Fixed\n\n- fix: a hand-written fix (#3)\n\n";

describe("release.sh with a hand-written [Unreleased] section (#391)", () => {
  it("renames [Unreleased] to the new version and puts an empty [Unreleased] above it", () => {
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES + OLD_ENTRY,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    const result = release(repo, "minor");
    expect(result.status, result.out).toBe(0);

    const changelog = read(repo, "CHANGELOG.md");
    expect(changelog).toBe(
      HEADER +
        "## [Unreleased]\n\n" +
        UNRELEASED_WITH_ENTRIES.replace("## [Unreleased]", `## [0.19.0] - ${DATE}`) +
        OLD_ENTRY,
    );
    // Nothing is generated from commit titles.
    expect(changelog).not.toContain("- feat: a new feature (#2)");
    expect(changelog.match(/^## \[0\.19\.0\]/gm)).toHaveLength(1);

    expect(JSON.parse(read(repo, "package.json")).version).toBe("0.19.0");
    expect(git(repo, "log", "-1", "--format=%s")).toBe("chore(release): v0.19.0");
    expect(git(repo, "cat-file", "-t", "v0.19.0")).toBe("tag");
    expect(git(repo, "rev-parse", "v0.19.0^{commit}")).toBe(git(repo, "rev-parse", "HEAD"));
    expect(remoteTags(repo)).toEqual(["v0.18.0", "v0.19.0"]);
    expect(git({ dir: repo.remote, env: repo.env }, "rev-parse", "main")).toBe(
      git(repo, "rev-parse", "HEAD"),
    );
  });

  it("considers only the first [Unreleased]: a stranded one further down stays as it is", () => {
    const stranded = "## [Unreleased]\n\n### Changed\n\n- chore: an old stranded line\n";
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES + OLD_ENTRY + "\n" + stranded,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    const result = release(repo, "patch");
    expect(result.status, result.out).toBe(0);
    const changelog = read(repo, "CHANGELOG.md");
    expect(changelog.startsWith(HEADER + `## [Unreleased]\n\n## [0.18.1] - ${DATE}\n`)).toBe(true);
    expect(changelog.endsWith(OLD_ENTRY + "\n" + stranded)).toBe(true);
    expect(changelog.match(/^## \[Unreleased\]$/gm)).toHaveLength(2);
  });

  it("generates an entry below an empty [Unreleased] when nothing was written by hand", () => {
    const repo = makeRepo({
      changelog: HEADER + "## [Unreleased]\n\n" + OLD_ENTRY,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    const result = release(repo, "minor");
    expect(result.status, result.out).toBe(0);
    const changelog = read(repo, "CHANGELOG.md");
    expect(changelog.startsWith(HEADER + `## [Unreleased]\n\n## [0.19.0] - ${DATE}\n`)).toBe(true);
    expect(changelog).toContain("- feat: a new feature (#2)");
    expect(changelog.match(/^## \[Unreleased\]$/gm)).toHaveLength(1);
    expect(remoteTags(repo)).toEqual(["v0.18.0", "v0.19.0"]);
  });

  it("generates an entry above the first version when the file has no [Unreleased]", () => {
    const repo = makeRepo({ changelog: HEADER + OLD_ENTRY, version: "0.18.0", prevTag: "v0.18.0" });
    const result = release(repo, "minor");
    expect(result.status, result.out).toBe(0);
    const changelog = read(repo, "CHANGELOG.md");
    expect(changelog.startsWith(HEADER + `## [0.19.0] - ${DATE}\n`)).toBe(true);
    expect(changelog).toContain("- feat: a new feature (#2)");
  });

  it("treats an [Unreleased] with sub-headings and no bullet as having no entries", () => {
    const repo = makeRepo({
      changelog: HEADER + "## [Unreleased]\n\n### Added\n\n### Fixed\n\n" + OLD_ENTRY,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    const result = release(repo, "minor");
    expect(result.status, result.out).toBe(0);
    const changelog = read(repo, "CHANGELOG.md");
    // Nothing was written by hand, so the entry comes from commit titles: the
    // released version must not be a pair of empty sub-headings.
    const released = changelog.slice(changelog.indexOf("## [0.19.0]")).split(/^## \[/m)[1];
    expect(released).toContain("- feat: a new feature (#2)");
    expect(released).toMatch(/^- /m);
  });

  it("does not take a pre-release heading for the new version's heading", () => {
    const preRelease = "## [0.19.0-rc.1] - 2026-12-01\n\n### Added\n\n- feat: a candidate (#4)\n\n";
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES + preRelease + OLD_ENTRY,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    const result = release(repo, "minor");
    expect(result.status, result.out).toBe(0);
    expect(read(repo, "CHANGELOG.md")).toBe(
      HEADER +
        "## [Unreleased]\n\n" +
        UNRELEASED_WITH_ENTRIES.replace("## [Unreleased]", `## [0.19.0] - ${DATE}`) +
        preRelease +
        OLD_ENTRY,
    );
    expect(git(repo, "log", "-1", "--format=%s")).toBe("chore(release): v0.19.0");
    expect(remoteTags(repo)).toEqual(["v0.18.0", "v0.19.0"]);
  });

  it("renames [Unreleased] on an initial release, when the repository has no tag", () => {
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES,
      version: "0.0.0",
      prevTag: "v0.0.0",
    });
    // makeRepo always tags its first commit: remove the tag here and on the
    // remote, so the pre-flight fetch cannot bring it back.
    git(repo, "tag", "-d", "v0.0.0");
    git(repo, "push", "-q", "origin", ":refs/tags/v0.0.0");
    expect(git(repo, "tag", "-l")).toBe("");

    const result = release(repo, "minor");
    expect(result.status, result.out).toBe(0);
    expect(result.out).toContain("initial release");
    expect(read(repo, "CHANGELOG.md")).toBe(
      HEADER +
        "## [Unreleased]\n\n" +
        UNRELEASED_WITH_ENTRIES.replace("## [Unreleased]", `## [0.1.0] - ${DATE}`),
    );
    expect(JSON.parse(read(repo, "package.json")).version).toBe("0.1.0");
    expect(git(repo, "rev-parse", "v0.1.0^{commit}")).toBe(git(repo, "rev-parse", "HEAD"));
    expect(remoteTags(repo)).toEqual(["v0.1.0"]);
  });
});

const PREPARED =
  HEADER +
  "## [Unreleased]\n\n## [0.19.0] - 2026-12-27\n\n### Added\n\n- feat: a new feature, by hand (#2)\n\n" +
  OLD_ENTRY;

describe("release.sh on a release that is already prepared (#391)", () => {
  it("makes no commit, changes no file, and tags HEAD", () => {
    const repo = makeRepo({ changelog: PREPARED, version: "0.19.0", prevTag: "v0.18.0" });
    const before = git(repo, "rev-parse", "HEAD");
    const result = release(repo, "minor");
    expect(result.status, result.out).toBe(0);

    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(read(repo, "CHANGELOG.md")).toBe(PREPARED);
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(git(repo, "cat-file", "-t", "v0.19.0")).toBe("tag");
    expect(git(repo, "rev-parse", "v0.19.0^{commit}")).toBe(before);
    expect(remoteTags(repo)).toEqual(["v0.18.0", "v0.19.0"]);
  });

  it("stops when the increment does not lead to the prepared version", () => {
    const repo = makeRepo({ changelog: PREPARED, version: "0.19.0", prevTag: "v0.18.0" });
    const before = git(repo, "rev-parse", "HEAD");
    const result = release(repo, "patch");
    expectUntouched(repo, before, result);
    expect(result.out).toContain("0.19.0");
    expect(result.out).toContain("0.18.1");
  });

  it("stops when a prepared release also has entries under [Unreleased]", () => {
    const repo = makeRepo({
      changelog: PREPARED.replace("## [Unreleased]\n\n", UNRELEASED_WITH_ENTRIES),
      version: "0.19.0",
      prevTag: "v0.18.0",
    });
    const before = git(repo, "rev-parse", "HEAD");
    const result = release(repo, "minor");
    expectUntouched(repo, before, result);
    expect(result.out).toContain("also has entries under '## [Unreleased]'");
  });

  it("stops when package.json carries the new version and the changelog has no heading for it", () => {
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES + OLD_ENTRY,
      version: "0.19.0",
      prevTag: "v0.18.0",
    });
    const before = git(repo, "rev-parse", "HEAD");
    const result = release(repo, "minor");
    expectUntouched(repo, before, result);
    expect(result.out).toContain("CHANGELOG.md has no '## [0.19.0]' heading");
  });

  it("stops when the changelog has the new version's heading and package.json does not", () => {
    const repo = makeRepo({ changelog: PREPARED, version: "0.18.0", prevTag: "v0.18.0" });
    const before = git(repo, "rev-parse", "HEAD");
    const result = release(repo, "minor");
    expectUntouched(repo, before, result);
    expect(result.out).toContain("but package.json is at 0.18.0");
  });
});

describe("release.sh pre-flight (#391)", () => {
  it("stops when local main is not the commit origin/main points at", () => {
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES + OLD_ENTRY,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    writeFileSync(join(repo.dir, "local.txt"), "not pushed\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "feat: not pushed");
    const before = git(repo, "rev-parse", "HEAD");
    const result = release(repo, "minor");
    expectUntouched(repo, before, result);
    expect(result.out).toContain("origin/main");
  });

  it("stops when the working tree is dirty and leaves the edit, the commit and the tags alone", () => {
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES + OLD_ENTRY,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    const before = git(repo, "rev-parse", "HEAD");
    const changelog = read(repo, "CHANGELOG.md");
    writeFileSync(join(repo.dir, "feature.txt"), "an edit that is not committed\n");

    const result = release(repo, "minor");
    expect(result.status, result.out).not.toBe(0);
    expect(result.out).toContain("Working tree is dirty");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(git(repo, "status", "--porcelain")).toBe("M feature.txt");
    expect(read(repo, "feature.txt")).toBe("an edit that is not committed\n");
    expect(read(repo, "CHANGELOG.md")).toBe(changelog);
    expect(git(repo, "tag", "-l")).toBe("v0.18.0");
    expect(remoteTags(repo)).toEqual(["v0.18.0"]);
    expect(git({ dir: repo.remote, env: repo.env }, "rev-parse", "main")).toBe(before);
  });

  it("stops when a tag for the new version already exists, and does not move it", () => {
    const repo = makeRepo({
      changelog: HEADER + UNRELEASED_WITH_ENTRIES + OLD_ENTRY,
      version: "0.18.0",
      prevTag: "v0.18.0",
    });
    const before = git(repo, "rev-parse", "HEAD");
    // The tag sits on a commit HEAD does not descend from, so `git describe`
    // still reports v0.18.0 as the previous version.
    const elsewhere = git(
      repo,
      "commit-tree",
      git(repo, "rev-parse", "HEAD^{tree}"),
      "-m",
      "chore: elsewhere",
    );
    git(repo, "tag", "-a", "v0.19.0", elsewhere, "-m", "Release v0.19.0");

    const result = release(repo, "minor");
    expect(result.status, result.out).not.toBe(0);
    expect(result.out).toContain("Tag 'v0.19.0' exists here but not on origin");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(git(repo, "rev-parse", "v0.19.0^{commit}")).toBe(elsewhere);
    expect(remoteTags(repo)).toEqual(["v0.18.0"]);
    expect(git({ dir: repo.remote, env: repo.env }, "rev-parse", "main")).toBe(before);
  });
});

/**
 * The run the owner actually does. The fixture is the repository's own
 * CHANGELOG.md and package.json, whatever state they are in:
 *   - prepared (its version has a heading and [Unreleased] is empty): the
 *     previous tag is the version below it, and the script only tags;
 *   - curated ([Unreleased] has entries): the previous tag is the current
 *     version, and a patch release renames the section.
 */
describe("release.sh on this repository's own CHANGELOG.md and package.json (#391)", () => {
  const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf-8");
  const packageJson = readFileSync(join(ROOT, "package.json"), "utf-8");
  const version = (JSON.parse(packageJson) as { version: string }).version;
  const headings = [...changelog.matchAll(/^## \[([^\]]+)\]/gm)].map((m) => m[1]);
  const firstVersion = headings.findIndex((h) => h !== "Unreleased");
  const unreleasedBody =
    headings[0] === "Unreleased"
      ? changelog.slice(changelog.indexOf("## [Unreleased]") + 15).split(/^## \[/m)[0]
      : "";
  const hasUnreleasedEntries = unreleasedBody.trim() !== "";

  it.runIf(!hasUnreleasedEntries && headings[firstVersion] === version)(
    "prepared state: tags the version without a commit and leaves both files byte-identical",
    () => {
      const previous = headings[firstVersion + 1];
      const [a, b] = [version, previous].map((v) => v.split(".").map(Number));
      const increment = a[0] !== b[0] ? "major" : a[1] !== b[1] ? "minor" : "patch";
      const repo = makeRepo({ changelog, version, packageJson, prevTag: `v${previous}` });
      const before = git(repo, "rev-parse", "HEAD");
      const result = release(repo, increment);
      expect(result.status, result.out).toBe(0);
      expect(git(repo, "rev-parse", "HEAD")).toBe(before);
      expect(read(repo, "CHANGELOG.md")).toBe(changelog);
      expect(read(repo, "package.json")).toBe(packageJson);
      expect(git(repo, "rev-parse", `v${version}^{commit}`)).toBe(before);
      expect(remoteTags(repo)).toContain(`v${version}`);
    },
  );

  it.runIf(hasUnreleasedEntries && headings[firstVersion] === version)(
    "curated state: a patch release renames [Unreleased] and keeps every other line",
    () => {
      const [major, minor, patch] = version.split(".").map(Number);
      const next = `${major}.${minor}.${patch + 1}`;
      const repo = makeRepo({ changelog, version, packageJson, prevTag: `v${version}` });
      const result = release(repo, "patch");
      expect(result.status, result.out).toBe(0);
      expect(read(repo, "CHANGELOG.md")).toBe(
        changelog.replace("## [Unreleased]\n", `## [Unreleased]\n\n## [${next}] - ${DATE}\n`),
      );
      expect((JSON.parse(read(repo, "package.json")) as { version: string }).version).toBe(next);
      expect(remoteTags(repo)).toContain(`v${next}`);
    },
  );

  it("is in one of the two states the script releases from", () => {
    expect(headings[firstVersion]).toBe(version);
  });
});

/**
 * The script's format pre-flight covers every tracked markdown, JSON, YAML and
 * script file, which is more than the `format:check` gate does. A file outside
 * the gate that Prettier would rewrite stops the release before it starts.
 */
describe("release.sh format pre-flight on this repository (#391)", () => {
  it("scripts/format.sh --check passes", () => {
    const res = spawnSync("bash", ["scripts/format.sh", "--check"], {
      cwd: ROOT,
      env: { ...process.env, PATH: `${join(ROOT, "node_modules/.bin")}:${process.env.PATH ?? ""}` },
      encoding: "utf-8",
    }); // NOSONAR: read-only Prettier check of the working tree
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 120_000);
});

describe("release.sh and tags that are out of step with origin (#391)", () => {
  const curated = {
    changelog: HEADER + UNRELEASED_WITH_ENTRIES + OLD_ENTRY,
    version: "0.18.0",
    prevTag: "v0.18.0",
  };

  it("stops when the new version's tag exists on origin only", () => {
    const repo = makeRepo(curated);
    const before = git(repo, "rev-parse", "HEAD");
    const remoteRepo = { dir: repo.remote, env: repo.env };
    git(remoteRepo, "tag", "-a", "v0.19.0", "main", "-m", "Release v0.19.0");

    const result = release(repo, "minor");
    expect(result.status, result.out).not.toBe(0);
    expect(result.out).toContain("already exists on origin");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(git(repo, "tag", "-l")).toBe("v0.18.0");
    expect(git(remoteRepo, "rev-parse", "main")).toBe(before);
  });

  it("stops when the last tag was never pushed, instead of cutting the next version on top of it", () => {
    const repo = makeRepo({ changelog: PREPARED, version: "0.19.0", prevTag: "v0.18.0" });
    // An earlier run tagged v0.19.0 and its push failed; a commit came later.
    git(repo, "tag", "-a", "v0.19.0", "-m", "Release v0.19.0");
    writeFileSync(join(repo.dir, "later.txt"), "later\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "feat: later");
    const remoteRepo = { dir: repo.remote, env: repo.env };
    spawnSync("git", ["push", "-q", "origin", "HEAD:main"], { cwd: repo.dir, env: repo.env }); // NOSONAR: temp repository
    const before = git(repo, "rev-parse", "HEAD");

    const result = release(repo, "minor");
    expect(result.status, result.out).not.toBe(0);
    expect(result.out).toContain("The last tag 'v0.19.0' exists here but not on origin");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(remoteTags(repo)).toEqual(["v0.18.0"]);
    expect(git(remoteRepo, "rev-parse", "main")).toBe(before);
  });

  it("stops when no tag is reachable and package.json is ahead of a first release", () => {
    const repo = makeRepo({ changelog: PREPARED, version: "0.19.0", prevTag: "v0.18.0" });
    const remoteRepo = { dir: repo.remote, env: repo.env };
    git(repo, "tag", "-d", "v0.18.0");
    git(remoteRepo, "tag", "-d", "v0.18.0");
    const before = git(repo, "rev-parse", "HEAD");

    const result = release(repo, "minor");
    expect(result.status, result.out).not.toBe(0);
    expect(result.out).toContain("No release tag is reachable");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(remoteTags(repo)).toEqual([]);
  });

  it("does not take a version heading inside a code fence for a prepared release", () => {
    const fenced =
      HEADER +
      "## [Unreleased]\n\nExample:\n\n```\n## [0.19.0] - 2026-01-01\n```\n\n- feat: by hand (#2)\n\n" +
      OLD_ENTRY;
    const repo = makeRepo({ changelog: fenced, version: "0.19.0", prevTag: "v0.18.0" });
    const before = git(repo, "rev-parse", "HEAD");
    expectUntouched(repo, before, release(repo, "minor"));
  });
});
