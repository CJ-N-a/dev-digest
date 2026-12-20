#!/usr/bin/env python3
"""PreToolUse guard for the `spec-creator` subagent (wired in .claude/agents/spec-creator.md).

- Write/Edit: only YYYY-MM-DD-<feature>.md directly inside specs/, server/specs/,
  client/specs/, reviewer-core/specs/ or mcp/specs/. An existing file must be
  `Status: draft`, and the result must still be `Status: draft`.
- MultiEdit/NotebookEdit: always denied
- Agent: only subagent_type `researcher` (a type list in `tools` is ignored for subagents)
- Read: never .env files or ~/.devdigest/secrets.json
- Bash: allowlist — read-only git/ls/cat/rg/find only
Exit 2 = deny; stderr is shown to the agent as the reason.
"""
import os
import re
import sys

sys.dont_write_bytecode = True  # importing the shared lib must not leave __pycache__ in the repo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agent_guard_lib import Denied, base_read, rel, run  # noqa: E402

SPEC = (
    r"((server|client|reviewer-core|mcp)/)?specs/"
    r"\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])-[a-z0-9]+(-[a-z0-9]+)*\.md"
)


def is_draft(text):
    """Exactly one `Status:` line before the first section, and it says draft."""
    header = re.split(r"^## ", text, maxsplit=1, flags=re.M)[0]
    return re.findall(r"^Status:[ \t]*(.*?)[ \t]*$", header, flags=re.M) == ["draft"]


def check_write(root, tool, inp, target):
    if tool not in ("Write", "Edit"):
        raise Denied(f"{tool} is not allowed.")
    path = rel(root, target)
    if path is None:
        raise Denied(f"writing outside the repository is not allowed ({target or '?'}).")
    if not re.fullmatch(SPEC, path):
        raise Denied(f"{path} is not a spec (YYYY-MM-DD-<feature>.md directly inside a module's specs folder).")

    current = None
    if os.path.exists(target):
        with open(target, encoding="utf-8") as f:
            current = f.read()
        if not is_draft(current):
            raise Denied(f"{path} is not `Status: draft`; write a new spec that supersedes it.")

    if tool == "Write":
        result = inp.get("content", "")
    else:
        if current is None:
            raise Denied(f"{path} does not exist; create it with Write.")
        old, new = inp.get("old_string", ""), inp.get("new_string", "")
        if not old:
            raise Denied("Edit needs a non-empty old_string.")
        result = current.replace(old, new, -1 if inp.get("replace_all") else 1)
    if not is_draft(result):
        raise Denied("the spec header must keep exactly one `Status: draft` line; approval is set by the main session.")


run("spec-creator writes only draft specs", [base_read], check_write=check_write, agents=("researcher",))
