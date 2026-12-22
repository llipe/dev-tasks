# Recorded GitHub API answers for the merge gate

Hand-written for S-004 (#375) from GitHub's REST documentation for the endpoints of specification §6; never captured by running the code under test (test plan RV-2). Each file is the JSON body `gh api` prints on stdout for that endpoint. The extra fields (`patch`, `html_url`, `documentation_url`, …) are kept so the tests show the snapshot layer ignores what it does not read (FR-13, CT-13).

| File | Endpoint |
| --- | --- |
| `installation-repositories.json` | `GET /installation/repositories?per_page=1` with an App installation token |
| `user.json` | `GET /user` with a user token |
| `error-*.json` | the body of a failed call (`gh` prints `gh: <message> (HTTP <code>)` on stderr) |
| `repo.json`, `repo-view.json` | `GET /repos/{o}/{r}`; `gh repo view --json nameWithOwner` |
| `contents-file.json` | `GET /repos/{o}/{r}/contents/.dev-tasks/merge-gate.json?ref=<default>`; `content` is filled in by the scenario helper |
| `contents-dir.json`, `contents-symlink.json`, `contents-too-large.json` | the same path when it is a directory, a symlink, or over the API's 1 MB inline limit |
| `pull.json` | `GET /repos/{o}/{r}/pulls/{n}` |
| `files-page.json`, `comments-page.json` | one page of `.../pulls/{n}/files` and `.../issues/{n}/comments` |
| `permission.json` | `GET /repos/{o}/{r}/collaborators/{user}/permission` |
| `check-runs-page.json`, `status-page.json` | one page of `.../commits/{sha}/check-runs` and of the combined `.../commits/{sha}/status` |
| `issue-hold.json` | `GET /repos/{o}/{r}/issues/{h}` |
| `protection*.json` | `GET /repos/{o}/{r}/branches/{b}/protection`: protected, 404 "Branch not protected", 403 |
| `merge-*.json` | `PUT /repos/{o}/{r}/pulls/{n}/merge`: success, 405, 409 |
| `ref-delete-422.json` | `DELETE /repos/{o}/{r}/git/refs/heads/{b}` failing |
| `repo-comments-page.json` | one page of `GET /repos/{o}/{r}/issues/comments?since=<90 days ago>` (S-005): each comment carries `issue_url` |
| `pull-merged.json` | `GET /repos/{o}/{r}/pulls/{n}` for a merged pull request, with `merged_at`, `closed_at` and `merge_commit_sha` (S-005) |
| `check-runs-merge-commit.json` | one page of `.../commits/{merge sha}/check-runs`, with `completed_at` and a failed deploy run (S-005) |
| `comment-created.json` | `POST /repos/{o}/{r}/issues/{n}/comments` |
| `commit-pulls.json` | `GET /repos/{o}/{r}/commits/{sha}/pulls` for a merge commit: the pull request it merged, with `merged_at` and `merge_commit_sha` (S-006) |
| `labels-added.json` | `POST /repos/{o}/{r}/issues/{h}/labels`: the issue's labels after `merge-hold` is added (S-006) |
| `issue-reopened.json` | `PATCH /repos/{o}/{r}/issues/{h}` with `state=open` (S-006) |
