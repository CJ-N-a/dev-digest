"""Allow/deny tables for the subagent guard hooks.

Run from the repo root:  python3 -m unittest discover -s .claude/hooks/tests -v
Each case pipes a PreToolUse payload into the guard; ALLOW must exit 0,
DENY must exit 2 with a non-empty stderr reason.
"""
import json
import os
import subprocess
import sys
import unittest

sys.dont_write_bytecode = True

HOOKS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(HOOKS))


def run_guard(name, payload):
    env = dict(os.environ, CLAUDE_PROJECT_DIR=ROOT)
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
        bash("cd server && pnpm exec vitest run test/foo.test.ts -t \"returns 409\""),
        bash("cd client && pnpm typecheck"),
    ]
    DENY = COMMON_DENY + [
        edit("server/src/app.ts"),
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


if __name__ == "__main__":
    unittest.main()
