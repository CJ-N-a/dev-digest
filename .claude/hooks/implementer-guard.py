#!/usr/bin/env python3
"""PreToolUse guard for the `implementer` subagent (wired in .claude/agents/implementer.md).

- Write/Edit: inside the repo, never .env* (except .env.example), lockfiles,
  .claude/, .git/, INSIGHTS*.md, or specs and plans (specs/**, <package>/specs/**;
  e2e/specs/** holds test flows and stays writable)
- Read: never .env files or ~/.devdigest/secrets.json
- Bash: allowlist — read-only git/ls/cat/rg/find, `sed -n`, diff, typecheck, tests,
  arch:check, `pnpm db:generate`, installs from the lockfile, and cp/mv/mkdir/rm on
  single files outside the protected paths. Everything else is denied, so files are
  written with Write/Edit, not with heredocs, redirects or scripts.
Exit 2 = deny; stderr is shown to the agent as the reason.
"""
import glob
import os
import re
import sys

sys.dont_write_bytecode = True  # importing the shared lib must not leave __pycache__ in the repo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agent_guard_lib import Denied, arch_check, base_read, is_secret, rel, resolve, run, test_run  # noqa: E402

LOCKFILES = {"pnpm-lock.yaml", "package-lock.json", "yarn.lock"}
PROTECTED = [  # matched against the lower-cased path: the macOS filesystem ignores case
    (r"\.git(/.*)?", "git internals are off limits"),
    (r"\.claude(/.*)?", "agent/hook/skill config belongs to the main session"),
    (r"((server|client|reviewer-core|mcp)/)?specs(/.*)?", "specs and plans are read-only"),
    (r"(.*/)?insights[^/]*\.md", "return insight candidates in the report instead"),
]
FLAGS = {"cp": {"-p"}, "mv": set(), "mkdir": {"-p"}, "rm": {"-f"}}
INSTALLS = (
    ["pnpm", "install"], ["pnpm", "install", "--frozen-lockfile"], ["npm", "ci"],
    ["pnpm", "db:generate"],
)


def check_target(root, target):
    path = rel(root, target)
    if path is None:
        raise Denied(f"writing outside the repository is not allowed ({target or '?'}).")
    if is_secret(target):
        raise Denied(f"env/secret files are off limits ({path}); new config goes into .env.example.")
    if os.path.basename(path).lower() in LOCKFILES:
        raise Denied(f"lockfiles are managed only by the package manager ({path}).")
    for pattern, why in PROTECTED:
        if re.fullmatch(pattern, path.lower()):
            raise Denied(f"{why} ({path}).")


def check_write(root, tool, inp, target):
    check_target(root, target)


def expand(cwd, arg):
    """The literal path plus whatever the shell could expand it to."""
    if "{" in arg:
        raise Denied("brace expansion is not allowed in file commands.")
    literal = resolve(cwd, arg)
    return [literal] + [os.path.realpath(p) for p in glob.glob(os.path.join(cwd, os.path.expanduser(arg)))]


def file_command(root, cwd, tokens):
    name = tokens[0]
    if name not in FLAGS:
        return False
    flags = [a for a in tokens[1:] if a.startswith("-")]
    paths = [a for a in tokens[1:] if not a.startswith("-")]
    if not set(flags) <= FLAGS[name]:
        raise Denied(f"{name} allows only these flags: {', '.join(sorted(FLAGS[name])) or 'none'}.")
    if len(paths) < (2 if name in ("cp", "mv") else 1):
        raise Denied(f"{name}: missing path.")
    if name in ("mkdir", "rm"):
        for p in paths:
            for target in expand(cwd, p):
                check_target(root, target)
        return True
    dests = expand(cwd, paths[-1])
    for p in paths[:-1]:
        for source in expand(cwd, p):
            if is_secret(source):
                raise Denied("env/secret files are off limits.")
            if os.path.isdir(source):
                raise Denied(f"{name} works on single files, not directories.")
            if name == "mv":
                check_target(root, source)
            for dest in dests:
                check_target(root, os.path.realpath(os.path.join(dest, os.path.basename(source)))
                             if os.path.isdir(dest) else dest)
    return True


def build_tools(t):
    if t in INSTALLS or t[0] == "diff":
        return True
    # sed only to print a line range: sed -n '10,40p' file
    return t[:2] == ["sed", "-n"] and len(t) == 4 and bool(re.fullmatch(r"\d+(,(\d+|\$))?p", t[2]))


run(
    "implementer guard",
    [base_read, arch_check, test_run, build_tools],
    allow_env=True,
    check_write=check_write,
    path_cmd=file_command,
    hint="Create and change files with Write/Edit. If the plan needs something blocked, report it under Deviations.",
)
