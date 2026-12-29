#!/usr/bin/env bash
# scripts/release.sh — Automate release: CHANGELOG, version bump, commit, tag, push.
#
# Usage: ./scripts/release.sh <major|minor|patch>
#
# Pre-flight checks:
#   - Must be on the main branch
#   - Working tree must be clean
#   - Local main must be the commit origin/main points at
#   - scripts/format.sh --check must pass
#
# The script:
#   1. Determines the previous version tag (or treats all history as initial)
#   2. Computes the next semver version based on the provided increment type
#   3. Suggests an increment based on commit analysis (informational only)
#   4. Reads CHANGELOG.md and package.json and picks one of three paths,
#      before it writes anything:
#        - curated:  the first "## [Unreleased]" has entries. It is renamed to
#                    "## [X.Y.Z] - <date>" and an empty "## [Unreleased]" is
#                    put above it. Nothing is generated.
#        - generate: nothing is written under "## [Unreleased]" (or the file
#                    has no such heading). An entry is generated from commit
#                    titles, below the empty "## [Unreleased]" when there is one.
#        - prepared: package.json and CHANGELOG.md already carry X.Y.Z (a
#                    version pull request was merged). No file changes and no
#                    commit; HEAD is tagged.
#      Any other combination stops the script with nothing changed.
#   5. Updates package.json version to the new semver value (not when prepared)
#   6. Commits CHANGELOG.md + package.json (not when prepared)
#   7. Creates an annotated git tag
#   8. Pushes the commit to main and the tag to origin
#   9. The tag push triggers release-bundle.yml and publish-npm.yml

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# ─── Helpers ──────────────────────────────────────────────────────────────────

info()    { printf "[release] %s\n" "$*"; }
warn()    { printf "[release] WARNING: %s\n" "$*" >&2; }
error()   { printf "[release] ERROR: %s\n" "$*" >&2; }
die()     { error "$*"; exit 1; }

usage() {
  cat <<'EOF'
Usage: ./scripts/release.sh <major|minor|patch>

Arguments:
  major   Bump the major version (breaking changes)
  minor   Bump the minor version (new features)
  patch   Bump the patch version (bug fixes)

Options:
  -h, --help   Show this help message

The script turns the "## [Unreleased]" section of CHANGELOG.md into the new
version's entry (or generates an entry from commit titles when that section is
empty), bumps package.json version, commits both, creates an annotated git tag,
and pushes everything to trigger the release-bundle.yml and publish-npm.yml
workflows.

When package.json and CHANGELOG.md already carry the new version, it changes no
file and makes no commit: it tags HEAD and pushes the tag.
EOF
}

# ─── Semver Utilities ─────────────────────────────────────────────────────────

# Parse a version string like "1.2.3" into components
parse_version() {
  local version="${1#v}"
  local major minor patch
  IFS='.' read -r major minor patch <<< "$version"
  printf '%s %s %s' "${major:-0}" "${minor:-0}" "${patch:-0}"
}

# Bump version given current version and increment type
bump_version() {
  local current="$1" increment="$2"
  local major minor patch
  read -r major minor patch <<< "$(parse_version "$current")"

  case "$increment" in
    major) major=$((major + 1)); minor=0; patch=0 ;;
    minor) minor=$((minor + 1)); patch=0 ;;
    patch) patch=$((patch + 1)) ;;
    *) die "Invalid increment type: $increment" ;;
  esac

  printf '%d.%d.%d' "$major" "$minor" "$patch"
}

# ─── Pre-flight Checks ───────────────────────────────────────────────────────

preflight_branch() {
  local branch
  branch=$(git -C "$REPO_ROOT" rev-parse --abbrev-ref HEAD)
  if [ "$branch" != "main" ]; then
    die "Must be on the 'main' branch (currently on '$branch')."
  fi
}

preflight_clean_tree() {
  if ! git -C "$REPO_ROOT" diff --quiet || ! git -C "$REPO_ROOT" diff --cached --quiet; then
    die "Working tree is dirty. Commit or stash your changes first."
  fi
  # Also check for untracked files that would be problematic
  if [ -n "$(git -C "$REPO_ROOT" ls-files --others --exclude-standard)" ]; then
    die "Untracked files present. Commit, stash, or .gitignore them first."
  fi
}

# Local main must be the commit origin/main points at: the release commit and
# the tag are made here and pushed, so a stale or unpushed main would tag the
# wrong commit or fail at the push, after the tag exists locally.
preflight_in_sync() {
  if ! git -C "$REPO_ROOT" fetch --quiet origin main; then
    die "Could not fetch 'origin main'. Check the remote and your network, then retry."
  fi
  local local_head remote_head
  local_head=$(git -C "$REPO_ROOT" rev-parse HEAD)
  remote_head=$(git -C "$REPO_ROOT" rev-parse FETCH_HEAD)
  if [ "$local_head" != "$remote_head" ]; then
    die "Local main (${local_head:0:7}) is not the commit origin/main points at (${remote_head:0:7}). Run 'git pull --ff-only' or push your commits first."
  fi
}

preflight_format() {
  info "Running format check ..."
  if ! "$REPO_ROOT/scripts/format.sh" --check; then
    die "Format check failed. Run './scripts/format.sh --write' to fix, then retry."
  fi
  info "Format check passed."
}

# ─── gh CLI Utilities ─────────────────────────────────────────────────────────

GH_AVAILABLE=false

check_gh_cli() {
  if ! command -v gh >/dev/null 2>&1; then
    warn "gh CLI not found. PR metadata will not be included in the changelog."
    return
  fi
  if ! gh auth status >/dev/null 2>&1; then
    warn "gh CLI not authenticated. PR metadata will not be included in the changelog."
    return
  fi
  GH_AVAILABLE=true
}

# ─── Commit Analysis ─────────────────────────────────────────────────────────

# Suggest an increment based on commit messages since the last tag
suggest_increment() {
  local range="$1"
  local commits
  commits=$(git -C "$REPO_ROOT" log "$range" --pretty=format:"%s%n%b" 2>/dev/null || true)

  if printf '%s' "$commits" | grep -qiE '(^feat!:|BREAKING CHANGE)'; then
    printf 'major'
  elif printf '%s' "$commits" | grep -qE '^feat(\(.+\))?:'; then
    printf 'minor'
  else
    printf 'patch'
  fi
}

# ─── Changelog Generation ────────────────────────────────────────────────────

generate_changelog_entry() {
  local version="$1" date="$2" range="$3"
  local features="" fixes="" other=""

  # Collect commits grouped by type
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    if printf '%s' "$line" | grep -qE '^feat(\(.+\))?!?:'; then
      features="${features}- ${line}
"
    elif printf '%s' "$line" | grep -qE '^fix(\(.+\))?:'; then
      fixes="${fixes}- ${line}
"
    else
      other="${other}- ${line}
"
    fi
  done <<< "$(git -C "$REPO_ROOT" log "$range" --pretty=format:"%s" 2>/dev/null)"

  # Collect merged PR info if gh is available
  local pr_section=""
  if [ "$GH_AVAILABLE" = true ]; then
    local prev_tag_date=""
    # Get the date of the previous tag to filter PRs
    local prev_tag="${range%%\.\.*}"
    if [ "$prev_tag" != "" ] && git -C "$REPO_ROOT" rev-parse "$prev_tag" >/dev/null 2>&1; then
      prev_tag_date=$(git -C "$REPO_ROOT" log -1 --format="%aI" "$prev_tag" 2>/dev/null || true)
    fi

    local pr_data=""
    if [ -n "$prev_tag_date" ]; then
      pr_data=$(cd "$REPO_ROOT" && gh pr list --state merged --base main --json title,number,body --limit 100 2>/dev/null | \
        grep -o '"title":"[^"]*"\|"number":[0-9]*' 2>/dev/null || true)
    else
      pr_data=$(cd "$REPO_ROOT" && gh pr list --state merged --base main --json title,number --limit 100 2>/dev/null | \
        grep -o '"title":"[^"]*"\|"number":[0-9]*' 2>/dev/null || true)
    fi

    if [ -n "$pr_data" ]; then
      # Parse PR titles into the appropriate sections
      while IFS= read -r pr_line; do
        local pr_title=""
        local pr_num=""
        if [[ "$pr_line" =~ \"title\":\"([^\"]+)\" ]]; then
          pr_title="${BASH_REMATCH[1]}"
        fi
        if [[ "$pr_line" =~ \"number\":([0-9]+) ]]; then
          pr_num="${BASH_REMATCH[1]}"
        fi
        if [ -n "$pr_title" ] && [ -n "$pr_num" ]; then
          local pr_entry="- ${pr_title} (#${pr_num})"
          if printf '%s' "$pr_title" | grep -qE '^feat(\(.+\))?!?:'; then
            features="${features}${pr_entry}
"
          elif printf '%s' "$pr_title" | grep -qE '^fix(\(.+\))?:'; then
            fixes="${fixes}${pr_entry}
"
          fi
        fi
      done <<< "$pr_data"
    fi
  fi

  # Build the entry
  local entry="## [${version}] - ${date}
"

  if [ -n "$features" ]; then
    entry="${entry}
### Added

${features}"
  fi

  if [ -n "$fixes" ]; then
    entry="${entry}
### Fixed

${fixes}"
  fi

  if [ -n "$other" ]; then
    entry="${entry}
### Changed

${other}"
  fi

  printf '%s' "$entry"
}

# ─── CHANGELOG.md File Management ────────────────────────────────────────────

CHANGELOG_FILE="${REPO_ROOT}/CHANGELOG.md"
CHANGELOG_HEADER="# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).
"

ensure_changelog_exists() {
  if [ ! -f "$CHANGELOG_FILE" ]; then
    info "Creating CHANGELOG.md ..."
    printf '%s\n' "$CHANGELOG_HEADER" > "$CHANGELOG_FILE"
  fi
}

# Prints the state of the first "## [" heading of CHANGELOG.md:
#   entries  it is an Unreleased heading and something is written under it
#   empty    it is an Unreleased heading and nothing is written under it;
#            "### Added"-style sub-headings with no line below them are nothing
#   absent   it is a version heading, or the file has no heading (or no file)
# Only the first heading counts: an Unreleased heading further down is left
# alone. "## [unreleased]" and "## [Unreleased] - wip" are Unreleased headings.
unreleased_state() {
  [ -f "$CHANGELOG_FILE" ] || { printf 'absent'; return; }
  awk '
    /^## \[/ {
      if (!seen) { seen = 1; if ($0 !~ /^## \[[Uu]nreleased\]/) { print "absent"; done = 1; exit } ; next }
      exit
    }
    seen && /^###+[[:space:]]/ { next }
    seen && /[^[:space:]]/ { print "entries"; done = 1; exit }
    END { if (!done) print (seen ? "empty" : "absent") }
  ' "$CHANGELOG_FILE"
}

# True when CHANGELOG.md has a "## [<version>]" heading outside a code fence.
changelog_has_version() {
  [ -f "$CHANGELOG_FILE" ] || return 1
  awk -v h="## [$1]" '
    /^[[:space:]]*(```|~~~)/ { fenced = !fenced; next }
    !fenced && index($0, h) == 1 { found = 1 }
    END { exit !found }
  ' "$CHANGELOG_FILE"
}

# Curated path: rename the first Unreleased heading to "## [<version>] - <date>"
# and put an empty "## [Unreleased]" above it. Every other line is kept.
promote_unreleased() {
  local version="$1" date="$2" tmp_file
  tmp_file=$(mktemp)
  awk -v heading="## [${version}] - ${date}" '
    !done && /^## \[[Uu]nreleased\]/ { print "## [Unreleased]"; print ""; print heading; done = 1; next }
    { print }
  ' "$CHANGELOG_FILE" > "$tmp_file"
  cat "$tmp_file" > "$CHANGELOG_FILE"
  rm -f "$tmp_file"
}

# Generate path: insert the generated entry above the first version heading,
# which keeps an empty "## [Unreleased]" at the top when there is one.
insert_changelog_entry() {
  local entry="$1"
  local tmp_file
  tmp_file=$(mktemp)

  if grep -q "^## \[[0-9]" "$CHANGELOG_FILE" 2>/dev/null; then
    local inserted=false
    while IFS= read -r line || [ -n "$line" ]; do
      if [ "$inserted" = false ] && printf '%s' "$line" | grep -q "^## \[[0-9]"; then
        printf '%s\n\n' "$entry" >> "$tmp_file"
        inserted=true
      fi
      printf '%s\n' "$line" >> "$tmp_file"
    done < "$CHANGELOG_FILE"
  else
    # No version entries yet — append after the header (and any empty Unreleased)
    cat "$CHANGELOG_FILE" > "$tmp_file"
    printf '\n%s\n' "$entry" >> "$tmp_file"
  fi

  cat "$tmp_file" > "$CHANGELOG_FILE"
  rm -f "$tmp_file"
}

# Prints the version in package.json, or nothing when there is no package.json.
package_version() {
  local pkg_file="${REPO_ROOT}/package.json"
  [ -f "$pkg_file" ] || return 0
  PKG_FILE="$pkg_file" node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.env.PKG_FILE, 'utf-8')).version || ''))"
}

# ─── Main ─────────────────────────────────────────────────────────────────────

main() {
  # Parse arguments
  case "${1:-}" in
    -h|--help) usage; exit 0 ;;
    major|minor|patch) ;;
    "")  die "Missing required argument: increment type (major, minor, or patch). Use --help for usage." ;;
    *)   die "Invalid increment type: '$1'. Must be one of: major, minor, patch." ;;
  esac

  local increment="$1"

  # Pre-flight checks
  info "Running pre-flight checks ..."
  preflight_branch
  preflight_clean_tree
  preflight_in_sync
  preflight_format

  # Check gh CLI availability
  check_gh_cli

  # Determine previous version
  local prev_tag=""
  local commit_range=""
  prev_tag=$(git -C "$REPO_ROOT" describe --tags --abbrev=0 2>/dev/null || true)

  if [ -z "$prev_tag" ]; then
    info "No previous tags found. This will be the initial release."
    commit_range="HEAD"
    prev_tag="0.0.0"
  else
    # A last tag that origin does not have is a release whose tag push failed.
    # Cutting another version on top of it would leave that tag unpublished.
    local prev_on_remote
    prev_on_remote=$(git -C "$REPO_ROOT" ls-remote --tags origin "refs/tags/${prev_tag}") || die "Could not read the tags of 'origin'. Check the remote and your network, then retry."
    if [ -z "$prev_on_remote" ]; then
      die "The last tag '${prev_tag}' exists here but not on origin: an earlier run did not push it. Finish that release with 'git push origin main ${prev_tag}' before you cut another."
    fi
    commit_range="${prev_tag}..HEAD"
    info "Previous version: ${prev_tag}"
  fi

  # Check there are commits to release
  local commit_count
  if [ "$commit_range" = "HEAD" ]; then
    commit_count=$(git -C "$REPO_ROOT" rev-list HEAD --count 2>/dev/null || echo "0")
  else
    commit_count=$(git -C "$REPO_ROOT" rev-list "$commit_range" --count 2>/dev/null || echo "0")
  fi

  if [ "$commit_count" = "0" ]; then
    die "No commits found since ${prev_tag}. Nothing to release."
  fi

  # Suggest increment
  local log_range
  if [ "$commit_range" = "HEAD" ]; then
    log_range="HEAD"
  else
    log_range="${commit_range}"
  fi
  local suggested
  suggested=$(suggest_increment "$log_range")
  if [ "$suggested" != "$increment" ]; then
    info "Suggested increment based on commit analysis: ${suggested} (using provided: ${increment})"
  fi

  # Compute new version
  local new_version
  new_version=$(bump_version "$prev_tag" "$increment")
  local new_tag="v${new_version}"

  # Check if the tag already exists, here or on the remote. A tag that exists
  # only here is a release whose tag push failed: push that tag, do not rerun.
  local remote_tag
  remote_tag=$(git -C "$REPO_ROOT" ls-remote --tags origin "refs/tags/${new_tag}") || die "Could not read the tags of 'origin'. Check the remote and your network, then retry."
  if git -C "$REPO_ROOT" rev-parse -q --verify "refs/tags/${new_tag}" >/dev/null 2>&1; then
    if [ -z "$remote_tag" ]; then
      die "Tag '${new_tag}' exists here but not on origin: an earlier run did not push it. Finish that release with 'git push origin main ${new_tag}'. Do not rerun this script for it."
    fi
    die "Tag '${new_tag}' already exists. Choose a different increment."
  fi
  if [ -n "$remote_tag" ]; then
    die "Tag '${new_tag}' already exists on origin. Run 'git fetch --tags origin', then choose a different increment."
  fi

  info "New version: ${new_version} (${new_tag})"

  # Decide the path from CHANGELOG.md and package.json. Nothing is written
  # before this block ends, so a refusal leaves the repository as it was.
  local pkg_file="${REPO_ROOT}/package.json"
  local pkg_version unreleased has_heading=false mode=""
  pkg_version=$(package_version)
  unreleased=$(unreleased_state)
  if changelog_has_version "$new_version"; then has_heading=true; fi

  local prev_version="${prev_tag#v}"
  if [ -f "$pkg_file" ] && [ -z "$pkg_version" ]; then
    die "package.json has no version. Set it to ${prev_version} through a pull request, then retry."
  fi
  if [ -n "$pkg_version" ] && [ "$pkg_version" != "$new_version" ] && [ "$pkg_version" != "$prev_version" ]; then
    if [ "$prev_version" = "0.0.0" ]; then
      die "No release tag is reachable from HEAD, package.json is at ${pkg_version}, and '${increment}' gives ${new_version}. Run 'git fetch --tags origin' if tags are missing; for a first release set package.json to ${new_version} or 0.0.0."
    fi
    die "package.json is at ${pkg_version}, the last tag is ${prev_tag}, and '${increment}' gives ${new_version}. If ${pkg_version} is the release you prepared, use the increment that leads to it; otherwise set package.json back to ${prev_version}."
  fi

  local pkg_is_new=false
  if [ -n "$pkg_version" ] && [ "$pkg_version" = "$new_version" ]; then pkg_is_new=true; fi

  if [ "$has_heading" = true ] && { [ "$pkg_is_new" = true ] || [ -z "$pkg_version" ]; }; then
    if [ "$unreleased" = "entries" ]; then
      die "CHANGELOG.md already has '## [${new_version}]' and also has entries under '## [Unreleased]'. Move those entries under '## [${new_version}]' (they ship in this tag) or remove them, through a pull request, then retry."
    fi
    mode="prepared"
  elif [ "$has_heading" = true ]; then
    die "CHANGELOG.md already has '## [${new_version}]' but package.json is at ${pkg_version}. Set both to ${new_version} through a pull request, or remove the heading, then retry."
  elif [ "$pkg_is_new" = true ]; then
    die "package.json is already at ${new_version} but CHANGELOG.md has no '## [${new_version}]' heading. Add the heading through a pull request, or set package.json back to ${prev_version}, then retry."
  elif [ "$unreleased" = "entries" ]; then
    mode="curated"
  else
    mode="generate"
  fi

  local today
  today=$(date +%Y-%m-%d)

  if [ "$mode" = "prepared" ]; then
    info "package.json and CHANGELOG.md already carry ${new_version}: no file changes, no commit. Tagging HEAD."
  else
    if [ "$mode" = "curated" ]; then
      promote_unreleased "$new_version" "$today"
      info "Renamed '## [Unreleased]' to '## [${new_version}] - ${today}' in CHANGELOG.md"
    else
      local changelog_entry
      changelog_entry=$(generate_changelog_entry "$new_version" "$today" "$log_range")
      ensure_changelog_exists
      insert_changelog_entry "$changelog_entry"
      info "Generated the ${new_version} entry in CHANGELOG.md from commit titles"
    fi

    # Update package.json version
    if [ -f "$pkg_file" ]; then
      # Use node to update version in package.json (preserves formatting better than sed)
      PKG_FILE="$pkg_file" NEW_VERSION="$new_version" node -e "
        const fs = require('fs');
        const pkg = JSON.parse(fs.readFileSync(process.env.PKG_FILE, 'utf-8'));
        pkg.version = process.env.NEW_VERSION;
        fs.writeFileSync(process.env.PKG_FILE, JSON.stringify(pkg, null, 2) + '\n');
      "
      info "Updated package.json version to ${new_version}"
    fi

    # Commit changelog and package.json
    git -C "$REPO_ROOT" add CHANGELOG.md
    if [ -f "$pkg_file" ]; then
      git -C "$REPO_ROOT" add package.json
    fi
    git -C "$REPO_ROOT" commit -m "chore(release): ${new_tag}"
    info "Committed release changes"
  fi

  # Create annotated tag
  git -C "$REPO_ROOT" tag -a "$new_tag" -m "Release ${new_tag}"
  info "Created tag: ${new_tag}"

  # Push commit and tag
  # From here the tag exists locally. If a push fails, finish by pushing; a
  # rerun refuses (the tag exists) rather than cut another version.
  if ! git -C "$REPO_ROOT" push origin main || ! git -C "$REPO_ROOT" push origin "$new_tag"; then
    die "The push failed. The tag '${new_tag}' exists here only. Fix the cause, then run 'git push origin main ${new_tag}'. Do not rerun this script and do not delete the tag."
  fi
  info "Pushed release commit and tag: ${new_tag}"

  # Summary
  printf '\n'
  info "╔══════════════════════════════════════════════╗"
  info "║           Release Complete                   ║"
  info "╠══════════════════════════════════════════════╣"
  info "║  Version:  %-32s ║" "${new_version}"
  info "║  Tag:      %-32s ║" "${new_tag}"
  info "║  Commits:  %-32s ║" "${commit_count} since ${prev_tag}"
  info "╚══════════════════════════════════════════════╝"
  printf '\n'
  info "The tag push will trigger the release-bundle.yml and publish-npm.yml workflows."
  info "Check CI: https://github.com/llipe/dev-tasks/actions"
}

main "$@"
