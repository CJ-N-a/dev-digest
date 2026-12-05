#!/usr/bin/env python3
"""PreToolUse guard for the `doc-writer` subagent (wired in .claude/agents/doc-writer.md).

- Write/Edit/MultiEdit: only *.md under docs/** and <package>/docs/**, except
  docs/agent-prompts/**, docs/experiments/**, docs/skills-import/**,
  docs/improvement-plan-*.md. README.md (root and packages): insert-only edits
  whose inserted text contains a Markdown link; Write only if it does not exist.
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

DOC_TREES = r"(docs|server/docs|client/docs|reviewer-core/docs|e2e/docs)/.+\.md"
PROTECTED = r"docs/(agent-prompts/.*|experiments/.*|skills-import/.*|improvement-plan-[^/]*\.md)"
READMES = r"((server|client|reviewer-core|e2e)/)?README\.md"


def link_insert(old, new):
    if not old or old not in new:
        raise Denied("README edits must keep the existing text (insert-only).")
    added = new.replace(old, "", 1)
    if "](" not in added:
        raise Denied("README edits may only insert Markdown links.")


def check_write(root, tool, inp, target):
    if tool == "NotebookEdit":
        raise Denied("NotebookEdit is not allowed.")
    path = rel(root, target)
    if path is None:
        raise Denied(f"writing outside the repository is not allowed ({target or '?'}).")
    if re.fullmatch(READMES, path):
        if tool == "Write":
            if os.path.exists(target):
                raise Denied(f"{path} exists; add a link with Edit instead of rewriting it.")
            return
        edits = inp.get("edits") if tool == "MultiEdit" else [inp]
        for e in edits or []:
            if e.get("replace_all"):
                raise Denied("replace_all is not allowed on README files.")
            link_insert(e.get("old_string", ""), e.get("new_string", ""))
        return
    if re.fullmatch(PROTECTED, path):
        raise Denied(f"{path} is read-only for doc-writer (canonical prompts, experiment records, fixtures).")
    if not re.fullmatch(DOC_TREES, path):
        raise Denied(f"{path} is not a documentation page (*.md under docs/ or <package>/docs/).")


run("doc-writer writes only docs", [base_read], check_write=check_write)
