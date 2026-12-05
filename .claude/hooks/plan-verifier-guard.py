#!/usr/bin/env python3
"""PreToolUse guard for the `plan-verifier` subagent (wired in .claude/agents/plan-verifier.md).

- Write/Edit/MultiEdit/NotebookEdit: always denied (read-only agent)
- Read: never .env files or ~/.devdigest/secrets.json
- Bash: allowlist — read-only git/ls/cat/rg/find, `pnpm arch:check`, typecheck and
  test commands (no -u/--update/--coverage/--watch/--ui), env prefixes
  DOCKER_HOST=<literal> and TESTCONTAINERS_RYUK_DISABLED=true. No build, db:*,
  installs, docker or npx.
Exit 2 = deny; stderr is shown to the agent as the reason.
"""
import os
import sys

sys.dont_write_bytecode = True  # importing the shared lib must not leave __pycache__ in the repo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agent_guard_lib import arch_check, base_read, run, test_run  # noqa: E402

run("plan-verifier is read-only", [base_read, arch_check, test_run], allow_env=True)
