#!/usr/bin/env python3
"""Builds the SpendWise release board: which build of each service runs in dev,
sit, uat and prod.

Sources of truth, all read-only:
  - GitHub Deployments of each service repository: the commit the last
    successful promotion put in dev / sit / uat (written by promote.yml).
  - GitHub Releases: the version and commit released to prod (release.yml).
  - GHCR: the digest each environment tag points at, cross-checked against
    the digest of the commit's own image tag ("verified").

Writes <out>/index.html (the board) and <out>/environments.json (same data).
Needs GH_TOKEN, and `docker login ghcr.io` done beforehand.
"""
import datetime as dt
import html
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request

OWNER = "PrathameshMax"
SERVICES = [
    "spendwise-web",
    "spendwise-api-gateway",
    "spendwise-user-service",
    "spendwise-transaction-service",
    "spendwise-budget-service",
    "spendwise-analytics-service",
    "spendwise-notification-service",
    "spendwise-config-server",
    "spendwise-discovery-server",
]
ENVS = ["dev", "sit", "uat", "prod"]
TOKEN = os.environ["GH_TOKEN"]
_commit_cache = {}


def api(path):
    req = urllib.request.Request(
        f"https://api.github.com/{path}",
        headers={
            "Authorization": f"Bearer {TOKEN}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as err:
        if err.code == 404:
            return None
        raise


def digest_of(ref):
    result = subprocess.run(
        ["docker", "buildx", "imagetools", "inspect", ref, "--format", "{{json .Manifest}}"],
        capture_output=True, text=True,
    )
    if result.returncode != 0:
        return None
    try:
        return json.loads(result.stdout).get("digest")
    except json.JSONDecodeError:
        return None


def commit_info(repo, sha):
    key = (repo, sha)
    if key not in _commit_cache:
        data = api(f"repos/{OWNER}/{repo}/commits/{sha}") or {}
        commit = data.get("commit", {})
        _commit_cache[key] = {
            "subject": (commit.get("message") or "").splitlines()[0][:120] if commit else "",
            "date": (commit.get("author") or {}).get("date"),
        }
    return _commit_cache[key]


def last_successful_deployment(repo, env):
    deployments = api(f"repos/{OWNER}/{repo}/deployments?environment={env}&per_page=15") or []
    for deployment in deployments:
        statuses = api(f"repos/{OWNER}/{repo}/deployments/{deployment['id']}/statuses?per_page=1") or []
        if statuses and statuses[0]["state"] == "success":
            return {"sha": deployment["sha"], "at": statuses[0]["created_at"]}
    return None


def service_row(repo):
    image = f"ghcr.io/{OWNER.lower()}/{repo}"
    releases = [r for r in (api(f"repos/{OWNER}/{repo}/releases?per_page=30") or []) if not r.get("draft")]
    version_by_sha = {r["target_commitish"]: r["tag_name"] for r in releases}
    main = api(f"repos/{OWNER}/{repo}/commits/main") or {}
    main_sha = main.get("sha")

    row = {"repo": repo, "main": main_sha, "envs": {}}
    for env in ENVS:
        if env == "prod":
            latest = next(iter(releases), None)
            found = {"sha": latest["target_commitish"], "at": latest.get("published_at")} if latest else None
        else:
            found = last_successful_deployment(repo, env)
        if not found:
            row["envs"][env] = None
            continue

        sha = found["sha"]
        env_digest = digest_of(f"{image}:{env}")
        commit_digest = digest_of(f"{image}:{sha}")
        behind = None
        if main_sha and sha != main_sha:
            compare = api(f"repos/{OWNER}/{repo}/compare/{sha}...{main_sha}") or {}
            behind = compare.get("ahead_by")
        info = commit_info(repo, sha)
        row["envs"][env] = {
            "sha": sha,
            "version": version_by_sha.get(sha),
            "subject": info["subject"],
            "committed": info["date"],
            "deployed": found["at"],
            "digest": env_digest,
            "verified": bool(env_digest and commit_digest and env_digest == commit_digest),
            "behind_main": behind or 0,
        }
    return row


def esc(value):
    return html.escape(str(value), quote=True)


def cell(entry, previous):
    if entry is None:
        return '<td class="none">not deployed</td>'
    label = entry["version"] or entry["sha"][:7]
    same = previous is not None and previous["sha"] == entry["sha"]
    classes = "same" if same else ""
    flags = []
    if not entry["verified"]:
        flags.append('<span class="flag warn" title="The environment tag does not point at this commit\'s image">unverified</span>')
    if entry["behind_main"]:
        flags.append(f'<span class="flag">{esc(entry["behind_main"])} behind main</span>')
    digest = (entry["digest"] or "")[7:19]
    return (
        f'<td class="{classes}">'
        f'<div class="ver">{esc(label)}</div>'
        f'<div class="msg" title="{esc(entry["subject"])}">{esc(entry["subject"])}</div>'
        f'<div class="meta"><time datetime="{esc(entry["deployed"] or "")}">{esc(entry["deployed"] or "")}</time>'
        f'{" · " + esc(digest) if digest else ""}</div>'
        f'{"".join(flags)}</td>'
    )


def render(rows, generated):
    counts = {env: sum(1 for r in rows if r["envs"].get(env)) for env in ENVS}
    pending = sum(
        1 for r in rows
        if r["envs"].get("uat") and (not r["envs"].get("prod") or r["envs"]["prod"]["sha"] != r["envs"]["uat"]["sha"])
    )
    summary = "".join(
        f'<div class="stat"><b>{counts[env]}<small>/{len(rows)}</small></b><span>{env.upper()}</span></div>'
        for env in ENVS
    )
    body = "".join(
        "<tr>"
        f'<th scope="row"><a href="https://github.com/{OWNER}/{esc(r["repo"])}">{esc(r["repo"].removeprefix("spendwise-"))}</a></th>'
        + "".join(cell(r["envs"].get(env), r["envs"].get(ENVS[i - 1]) if i else None) for i, env in enumerate(ENVS))
        + "</tr>"
        for r in rows
    )
    template = open(os.path.join(os.path.dirname(__file__), "env-board.html"), encoding="utf-8").read()
    return (
        template.replace("{{SUMMARY}}", summary)
        .replace("{{ROWS}}", body)
        .replace("{{PENDING}}", str(pending))
        .replace("{{GENERATED}}", esc(generated))
    )


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "site"
    os.makedirs(out, exist_ok=True)
    generated = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = [service_row(repo) for repo in SERVICES]
    with open(os.path.join(out, "environments.json"), "w", encoding="utf-8") as fh:
        json.dump({"generated": generated, "environments": ENVS, "services": rows}, fh, indent=2)
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(render(rows, generated))
    print(f"Board written to {out}/ ({len(rows)} services)")


if __name__ == "__main__":
    main()
