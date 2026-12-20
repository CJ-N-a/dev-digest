"""Allow/deny tables for the subagent guard hooks.

Run from the repo root:  python3 -m unittest discover -s .claude/hooks/tests -v
Each case pipes a PreToolUse payload into the guard; ALLOW must exit 0,
DENY must exit 2 with a non-empty stderr reason.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True

HOOKS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(HOOKS))


def run_guard(name, payload, root=ROOT):
    env = dict(os.environ, CLAUDE_PROJECT_DIR=root)
    p = subprocess.run(
        [sys.executable, os.path.join(HOOKS, f"{name}-guard.py")],
        input=json.dumps(payload), capture_output=True, text=True, env=env, timeout=10,
    )
    return p.returncode, p.stderr


def bash(cmd):
    return {"tool_name": "Bash", "tool_input": {"command": cmd}}


def write(path, content="x"):
    return {"tool_name": "Write", "tool_input": {"file_path": path, "content": content}}


def edit(path, old="a", new="b"):
    return {"tool_name": "Edit", "tool_input": {"file_path": path, "old_string": old, "new_string": new}}


def read(path):
    return {"tool_name": "Read", "tool_input": {"file_path": path}}


def agent(kind=None):
    inp = {"description": "d", "prompt": "p"}
    return {"tool_name": "Agent", "tool_input": dict(inp, subagent_type=kind) if kind else inp}


class GuardCase(unittest.TestCase):
    GUARD = None
    ALLOW = []
    DENY = []

    def test_allow(self):
        for payload in self.ALLOW:
            with self.subTest(payload=payload):
                code, err = run_guard(self.GUARD, payload)
                self.assertEqual(code, 0, err)

    def test_deny(self):
        for payload in self.DENY:
            with self.subTest(payload=payload):
                code, err = run_guard(self.GUARD, payload)
                self.assertEqual(code, 2, f"not blocked: {payload}")
                self.assertTrue(err.strip().startswith("Blocked ("), err)


COMMON_DENY = [
    bash("rm -rf x"),
    bash("ls; rm x"),
    bash("ls || rm x"),
    bash("ls & rm x"),
    bash("echo $(whoami)"),
    bash("cat `ls`"),
    bash("cat $HOME/x"),
    bash("find . -name x -delete"),
    bash("find . -exec rm {} +"),
    bash("node -e \"1\""),
    bash("python3 -c 'print(1)'"),
    bash("cat server/.env"),
    bash("cat ~/.devdigest/secrets.json"),
    read("server/.env"),
    bash("cd /tmp && ls"),
    bash("cd .. && ls"),
    bash("rg \"x"),
    bash("git checkout main"),
    bash("git diff --output=x.patch"),
    bash("pnpm install"),
    bash("npm ci"),
    bash("docker ps"),
    bash("pnpm build"),
    bash("cd server && pnpm db:migrate"),
    bash("ls | xargs rm"),
    bash("ls | sort -o out.txt"),
    bash("rg --pre cat x"),
    bash("ls\nrm x"),
    bash("FOO=1 ls"),
]

COMMON_ALLOW = [
    bash("git diff --name-only main...HEAD"),
    bash("git log --oneline -5"),
    bash("rg -n \"from '(\\.\\./)+(server|client|reviewer-core)/\" client/src"),
    bash("rg -n '$inferSelect' server/src | head -20"),
    bash("find server/src -name '*.ts' -newer README.md"),
    read("server/src/app.ts"),
    read("server/.env.example"),
]


class ArchitectureReviewerGuardTest(GuardCase):
    GUARD = "architecture-reviewer"
    ALLOW = COMMON_ALLOW + [
        bash(f"cd {ROOT}/server && pnpm arch:check"),
        bash("cd server && pnpm arch:check 2>&1 | tail -50"),
        bash("cd server && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --output-type err-long"),
    ]
    DENY = COMMON_DENY + [
        write("docs/x.md"),
        edit("server/src/app.ts"),
        bash("cd server && pnpm arch:check > out.txt"),
        bash("pnpm exec depcruise src --output-to x.html"),
        bash("pnpm exec depcruise --init"),
        bash("pnpm test"),
        bash("cd server && pnpm exec vitest run"),
    ]


class PlanVerifierGuardTest(GuardCase):
    GUARD = "plan-verifier"
    ALLOW = COMMON_ALLOW + [
        bash("cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'"),
        bash("cd client && pnpm test"),
        bash("cd reviewer-core && npm test"),
        bash("cd server && pnpm typecheck"),
        bash("cd reviewer-core && npm run typecheck"),
        bash("cd server && DOCKER_HOST=unix:///Users/x/.colima/default/docker.sock "
             "TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test"),
        bash("cd server && pnpm arch:check"),
        bash("cd server && pnpm exec vitest run test/foo.test.ts 2>&1 | tail -30"),
    ]
    DENY = COMMON_DENY + [
        bash("pnpm exec vitest run -u"),
        bash("pnpm test -- --update"),
        bash("pnpm exec vitest run --coverage"),
        bash("cd client && pnpm build"),
        bash("npx stryker run"),
        bash("DOCKER_HOST=$(docker context inspect) pnpm exec vitest run"),
        bash("TESTCONTAINERS_RYUK_DISABLED=false pnpm exec vitest run"),
        bash("pnpm exec tsc"),
        write("specs/plans/x.md"),
        edit("server/src/app.ts"),
    ]


class TestWriterGuardTest(GuardCase):
    GUARD = "test-writer"
    ALLOW = COMMON_ALLOW + [
        write("server/test/foo.test.ts"),
        write("server/test/foo.it.test.ts"),
        write("server/src/modules/skills/application-services/create-skill.test.ts"),
        write("server/src/modules/skills/domain-services/ports.fakes.ts"),
        edit("server/src/adapters/mocks.ts"),
        write("client/src/app/agents/_components/AgentCard/AgentCard.test.tsx"),
        edit("client/src/test/render-with-providers.tsx"),
        write("reviewer-core/test/x.test.ts"),
        write(f"{ROOT}/reviewer-core/src/prompt.test.ts"),
        write("mcp/test/x.test.ts"),
        bash("cd mcp && pnpm test"),
        bash("cd server && pnpm exec vitest run test/foo.test.ts -t \"returns 409\""),
        bash("cd client && pnpm typecheck"),
    ]
    DENY = COMMON_DENY + [
        edit("server/src/app.ts"),
        edit("mcp/src/server.ts"),
        edit("client/src/test/setup.ts"),
        edit("client/vitest.config.ts"),
        edit("server/package.json"),
        edit("server/test/../src/app.ts"),
        write("server/test/.env"),
        write("e2e/specs/x.flow.json"),
        write(".claude/agents/x.md"),
        write("specs/plans/x.md"),
        edit("client/src/lib/hooks/agents.ts"),
        write("/tmp/x.test.ts"),
        bash("sed -i '' s/a/b/ server/src/app.ts"),
        bash("cp a.test.ts server/src/x.ts"),
        bash("git restore server/src/app.ts"),
        bash("git stash"),
        bash("pnpm exec vitest run -u"),
        bash("cd server && pnpm db:seed"),
        bash("cd server && pnpm arch:check"),
        bash("echo x > server/test/a.test.ts"),
    ]


INSTALLS = [bash("pnpm install"), bash("npm ci")]  # implementer may install from the lockfile


class ImplementerGuardTest(GuardCase):
    GUARD = "implementer"
    ALLOW = COMMON_ALLOW + INSTALLS + [
        edit("server/src/app.ts"),
        write("mcp/src/tools/x.ts", "process.env.X"),
        write("server/.env.example"),
        write("e2e/specs/x.flow.json"),
        edit("server/AGENTS.md"),
        bash("cd server && pnpm typecheck 2>&1 | tail -15 && pnpm arch:check | tail -3"),
        bash("cd server && pnpm exec vitest run test/foo.test.ts"),
        bash("cd server && pnpm db:generate"),
        bash("cd mcp && pnpm test"),
        bash("sed -n '10,40p' server/src/app.ts"),
        bash("cp server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts"),
        bash("diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts"),
        bash("mkdir -p 'client/src/app/repos/[repoId]/_components/X'"),
        bash("rm server/src/old.ts"),
    ]
    DENY = [c for c in COMMON_DENY if c not in INSTALLS] + [
        edit("specs/M7-blast-radius.md"),
        edit("specs/plans/M7-blast-radius.md"),
        write("server/specs/2026-12-18-x.md"),
        write("mcp/specs/x.md"),
        write(".claude/agents/foo.md"),
        write(".CLAUDE/agents/foo.md"),
        write(".git/hooks/pre-commit"),
        write("server/INSIGHTS.md"),
        write("server/.env"),
        edit("server/pnpm-lock.yaml"),
        write("/tmp/x.ts"),
        bash("echo x > .claude/agents/foo.md"),
        bash("sed -i s/a/b/ specs/plans/M7-blast-radius.md"),
        bash("sed -n 'w out.txt' README.md"),
        bash("git -C . commit -m x"),
        bash("git commit -m x"),
        bash("git push"),
        bash("git stash"),
        bash("cp README.md .claude/agents"),
        bash("cp README.md .claud[e]/agents"),
        bash("cd .claude && cp README.md x.md"),
        bash("cp README.md specs"),
        bash("cp -r server/src x"),
        bash("mv specs old-specs"),
        bash("mv specs/README.md README2.md"),
        bash("rm specs/README.md"),
        bash("rm -r server/src"),
        bash("rm /tmp/x"),
        bash("mkdir .claude/x"),
        bash("pnpm add zod"),
        bash("npm install zod"),
        bash("pnpm exec drizzle-kit push"),
        bash("docker compose down -v"),
        bash("python3 - <<'E'\nprint(1)\nE"),
    ]

    def test_shell_cwd(self):
        payload = dict(bash("cp agents/README.md agents/x.md"), cwd=os.path.join(ROOT, ".claude"))
        self.assertEqual(run_guard(self.GUARD, payload)[0], 2)


class DocWriterGuardTest(GuardCase):
    GUARD = "doc-writer"
    ALLOW = COMMON_ALLOW + [
        write("docs/features/M2-skills.md"),
        write("docs/adr/0001-onion-architecture.md"),
        write("docs/README.md"),
        write("server/docs/data-model.md"),
        edit("README.md", "## Testing & CI", "- [Docs](docs/README.md)\n\n## Testing & CI"),
        {"tool_name": "MultiEdit", "tool_input": {"file_path": "server/README.md", "edits": [
            {"old_string": "## API", "new_string": "See [data model](docs/data-model.md).\n\n## API"}]}},
        bash("git log --oneline -- server/src/modules/skills"),
    ]
    DENY = COMMON_DENY + [
        write("README.md"),
        edit("README.md", "## Testing & CI\nsome text", "## Testing & CI"),
        edit("README.md", "## Testing & CI", "Plain prose.\n\n## Testing & CI"),
        {"tool_name": "Edit", "tool_input": {"file_path": "README.md", "old_string": "x",
                                             "new_string": "[a](b) x", "replace_all": True}},
        write("docs/agent-prompts/general-reviewer.md"),
        write("docs/experiments/m2-skills/RESULTS.md"),
        write("docs/skills-import/x.md"),
        write("docs/improvement-plan-2026-11-28.md"),
        write("docs/architecture/c4.png"),
        write("server/AGENTS.md"),
        write("specs/M2-skills.md"),
        write("server/src/app.ts"),
        bash("pnpm test"),
        bash("npx mmdc -i a.md"),
        bash("cat docs/a.md > docs/b.md"),
        bash("cd server && pnpm arch:check"),
    ]


DRAFT = "# Spec: X\nSpec ID: SPEC-01\nStatus: draft\n\n## Problem and user\ntext\n"


class SpecCreatorGuardTest(GuardCase):
    GUARD = "spec-creator"
    ALLOW = [
        write("specs/2026-12-17-guard-test.md", DRAFT),
        write("server/specs/2026-12-17-guard-test.md", DRAFT),
        write("client/specs/2026-12-17-guard-test.md", DRAFT),
        write("reviewer-core/specs/2026-12-17-guard-test.md", DRAFT),
        write("mcp/specs/2026-12-17-guard-test.md", DRAFT),
        bash("git log --oneline -5 | head -3"),
        bash("rg 'Spec ID:' specs server/specs && ls specs"),
        read("client/src/vendor/ui/README.md"),
        agent("researcher"),
    ]
    DENY = COMMON_DENY + [
        write("specs/README.md", DRAFT),
        write("specs/M7-blast-radius.md", DRAFT),
        write("specs/guard-test.md", DRAFT),
        write("specs/2026-13-17-guard-test.md", DRAFT),
        write("specs/2026-12-17-Guard_Test.md", DRAFT),
        write("specs/plans/2026-12-17-guard-test.md", DRAFT),
        write("specs/../docs/2026-12-17-guard-test.md", DRAFT),
        write("e2e/specs/2026-12-17-guard-test.md", DRAFT),
        write("server/src/app.ts", DRAFT),
        write("/tmp/specs/2026-12-17-guard-test.md", DRAFT),
        write("specs/2026-12-17-guard-test.md", DRAFT.replace("draft", "approved")),
        write("specs/2026-12-17-guard-test.md", "no status"),
        edit("specs/2026-12-17-guard-test.md"),
        bash("pnpm test"),
        bash("ls > specs/x.md"),
        agent("implementer"),
        agent("fork"),
        agent(),
    ]

    def test_existing_spec(self):
        approve = ("Status: draft", "Status: approved")
        cases = [  # (status on disk, tool, (old, new) or new content, exit code)
            ("draft", "Edit", ("text", "new text"), 0),
            ("draft", "Write", DRAFT + "more", 0),
            ("draft", "Edit", approve, 2),
            ("approved", "Edit", ("text", "new text"), 2),
            ("approved", "Write", DRAFT, 2),
            ("implemented", "Write", DRAFT, 2),
            ("superseded", "Write", DRAFT, 2),
        ]
        for status, tool, change, expected in cases:
            with self.subTest(status=status, tool=tool, change=change), tempfile.TemporaryDirectory() as root:
                os.mkdir(os.path.join(root, "specs"))
                path = os.path.join(root, "specs", "2026-12-17-x.md")
                with open(path, "w", encoding="utf-8") as f:
                    f.write(DRAFT.replace("Status: draft", f"Status: {status}"))
                payload = write(path, change) if tool == "Write" else edit(path, *change)
                code, err = run_guard(self.GUARD, payload, root)
                self.assertEqual(code, expected, err)


if __name__ == "__main__":
    unittest.main()
