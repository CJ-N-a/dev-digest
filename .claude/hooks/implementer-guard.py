#!/usr/bin/env python3
"""PreToolUse guard for the `implementer` subagent (wired in .claude/agents/implementer.md).

- Write/Edit: never .env* (except .env.example), lockfiles, secrets.json,
  .claude/ config, or the plan files in specs/plans/
- Read: never .env files or ~/.devdigest/secrets.json
- Bash: no commits/pushes/history rewrites, no new dependencies, no destructive
  docker/db/file commands (installing from the existing lockfile is allowed)
Exit 2 = deny; stderr is shown to the agent as the reason.
"""
import json
import os
import re
import sys

try:
    data = json.load(sys.stdin)
except Exception:
    sys.exit(0)  # never break tool calls on malformed input

tool = data.get("tool_name", "")
inp = data.get("tool_input") or {}
root = os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())


def deny(reason):
    print(f"Blocked (implementer guard): {reason} If the plan needs this, stop and report it under Deviations.", file=sys.stderr)
    sys.exit(2)


def resolve(path):
    if not path:
        return ""
    path = os.path.expanduser(path)
    if not os.path.isabs(path):
        path = os.path.join(root, path)
    return os.path.realpath(path)


def is_secret(path):
    base = os.path.basename(path)
    return (base.startswith(".env") and base != ".env.example") or path.endswith(
        os.path.join(".devdigest", "secrets.json")
    )


LOCKFILES = {"pnpm-lock.yaml", "package-lock.json", "yarn.lock"}

if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
    target = resolve(inp.get("file_path") or inp.get("notebook_path"))
    rel = os.path.relpath(target, root) if target else "?"
    if is_secret(target):
        deny(f"editing env/secret files is not allowed ({rel}); new config goes into .env.example.")
    if os.path.basename(target) in LOCKFILES:
        deny(f"lockfiles are never hand-edited ({rel}).")
    if rel.startswith(".claude" + os.sep):
        deny(f"agent/hook/settings config is out of scope ({rel}).")
    if rel.startswith(os.path.join("specs", "plans") + os.sep):
        deny(f"the plan is read-only for the implementer ({rel}).")
    if not target.startswith(root + os.sep):
        deny(f"writing outside the repository is not allowed ({target}).")

if tool == "Read" and is_secret(resolve(inp.get("file_path"))):
    deny("reading .env files or secrets.json is not allowed.")

if tool == "Bash":
    cmd = inp.get("command", "")
    blocked = [
        (r"\bgit\s+(commit|push|pull|checkout|switch|reset|rebase|merge|cherry-pick|revert|"
         r"clean|tag|am|apply|worktree|branch\s+-[dDmM]|stash\s+(drop|clear|pop))\b",
         "git history/branch changes belong to the user"),
        (r"\bgit\s+restore\b", "restoring files can discard work; report instead"),
        (r"\b(pnpm|yarn)\s+(add|remove|rm|up|update|upgrade)\b|\bnpm\s+(install|i|uninstall|update)\s+[^-\s]",
         "adding/removing/upgrading dependencies is not part of implementation (pnpm install / npm ci are fine)"),
        (r"\bdocker\s+(compose\s+)?(down|rm|volume|system|prune)\b|\bdocker\s+compose\s+.*\bdown\b",
         "destructive docker commands (devdigest_pgdata volume)"),
        (r"\bdrizzle-kit\s+(push|drop)\b|\bDROP\s+(TABLE|DATABASE|SCHEMA)\b",
         "destructive database commands"),
        (r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*f|\brm\s+-[a-zA-Z]*f[a-zA-Z]*r", "recursive force delete"),
        (r"\.env\b(?!\.example)|secrets\.json", "env/secret files are off limits"),
        (r"(pnpm-lock\.yaml|package-lock\.json)", "lockfiles are managed only by the package manager"),
        (r"\bgh\s+\S+\s+(create|edit|close|merge|comment|delete|review)\b", "GitHub writes belong to the user"),
    ]
    for pat, why in blocked:
        if re.search(pat, cmd, re.IGNORECASE if "DROP" in pat else 0):
            deny(f"{why}.")

sys.exit(0)
