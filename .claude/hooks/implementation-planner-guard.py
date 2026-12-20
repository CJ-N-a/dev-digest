#!/usr/bin/env python3
"""PreToolUse guard for the `implementation-planner` subagent (wired in .claude/agents/implementation-planner.md).

- Write: only inside specs/plans/ (the Implementation Plan file); specs/*.md stay read-only
- Read: never .env files or ~/.devdigest/secrets.json
- Bash: read-only commands only (no redirects, deletes, moves, in-place edits,
  git state changes, installs, docker, migrations)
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
PLANS = os.path.join(root, "specs", "plans")


def deny(reason):
    print(f"Blocked (implementation-planner is read-only except specs/plans/): {reason}", file=sys.stderr)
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


if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
    target = resolve(inp.get("file_path") or inp.get("notebook_path"))
    if not (target.startswith(PLANS + os.sep) and target.endswith(".md")):
        deny(f"{tool} is allowed only for specs/plans/*.md, got {target or '?'}.")

if tool == "Read" and is_secret(resolve(inp.get("file_path"))):
    deny("reading .env files or secrets.json is not allowed.")

if tool == "Bash":
    cmd = inp.get("command", "")
    # harmless redirects: 2>&1, >/dev/null, 2>/dev/null
    scrubbed = re.sub(r"\d?>&\d|\d?>\s*/dev/null", "", cmd)
    write_like = [
        r">", r"\btee\b", r"\bsed\s+-i", r"\bperl\s+-[a-z]*i", r"\brm\b", r"\bmv\b",
        r"\bcp\b", r"\bmkdir\b", r"\btouch\b", r"\btruncate\b", r"\bchmod\b", r"\bln\b",
        r"\bgit\s+(commit|push|pull|checkout|switch|reset|restore|rebase|merge|cherry-pick|"
        r"revert|stash|clean|add|rm|mv|tag|branch\s+-[dDmM]|apply|am|fetch|worktree)\b",
        r"\b(pnpm|npm|npx|yarn)\s+(i|install|add|remove|rm|uninstall|update|up|ci|run|exec|dlx)\b",
        r"\bdocker\b", r"\bdrizzle-kit\b", r"\bpsql\b", r"\bcurl\b.*\s-X\s*(POST|PUT|PATCH|DELETE)",
        r"\bgh\s+\S+\s+(create|edit|close|merge|comment|delete|review)\b",
        r"\.env\b(?!\.example)", r"secrets\.json",
    ]
    for pat in write_like:
        if re.search(pat, scrubbed):
            deny(f"Bash command matches a non-read-only pattern ({pat}).")

sys.exit(0)
