#!/usr/bin/env python3
"""PreToolUse guard for the `test-writer` subagent (wired in .claude/agents/test-writer.md).

- Write/Edit/MultiEdit: only test files — server/test/**, server/src/**/*.test.ts,
  server/src/**/*.fakes.ts, server/src/adapters/mocks.ts, client/src/**/*.test.ts(x),
  client/src/test/** (except setup.ts), reviewer-core/test/**, reviewer-core/src/**/*.test.ts,
  mcp/test/**
- Read: never .env files or ~/.devdigest/secrets.json
- Bash: allowlist — read-only git/ls/cat/rg/find, typecheck and test commands
  (no -u/--coverage/--watch), env prefixes DOCKER_HOST=<literal>,
  TESTCONTAINERS_RYUK_DISABLED=true. No arch:check, build, installs, git state changes.
Exit 2 = deny; stderr is shown to the agent as the reason.
"""
import os
import re
import sys

sys.dont_write_bytecode = True  # importing the shared lib must not leave __pycache__ in the repo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agent_guard_lib import Denied, base_read, rel, run, test_run  # noqa: E402

ALLOWED = [
    r"server/test/.+",
    r"server/src/.+\.test\.ts",
    r"server/src/.+\.fakes\.ts",
    r"server/src/adapters/mocks\.ts",
    r"client/src/.+\.test\.tsx?",
    r"client/src/test/.+",
    r"reviewer-core/test/.+",
    r"reviewer-core/src/.+\.test\.ts",
    r"mcp/test/.+",
]
DENIED = [r"client/src/test/setup\.ts", r".*(^|/)(package\.json|tsconfig[^/]*\.json|vitest\.config\.[^/]+)"]


def check_write(root, tool, inp, target):
    if tool == "NotebookEdit":
        raise Denied("NotebookEdit is not allowed.")
    path = rel(root, target)
    if path is None:
        raise Denied(f"writing outside the repository is not allowed ({target or '?'}).")
    if any(re.fullmatch(p, path) for p in DENIED) or not any(re.fullmatch(p, path) for p in ALLOWED):
        raise Denied(f"{path} is not a test file.")


run(
    "test-writer writes only test files",
    [base_read, test_run],
    allow_env=True,
    check_write=check_write,
    hint="If production code must change, report it as a suspected defect.",
)
