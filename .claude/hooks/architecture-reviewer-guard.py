#!/usr/bin/env python3
"""PreToolUse guard for the `architecture-reviewer` subagent
(wired in .claude/agents/architecture-reviewer.md).

- Write/Edit/MultiEdit/NotebookEdit: always denied (read-only agent)
- Read: never .env files or ~/.devdigest/secrets.json
- Bash: allowlist — read-only git/ls/cat/rg/find, `pnpm arch:check`,
  `pnpm exec depcruise` without --output-to/-f/--init
Exit 2 = deny; stderr is shown to the agent as the reason.
"""
import os
import sys

sys.dont_write_bytecode = True  # importing the shared lib must not leave __pycache__ in the repo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agent_guard_lib import arch_check, base_read, run  # noqa: E402

run("architecture-reviewer is read-only", [base_read, arch_check])
