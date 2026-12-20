"""Shared helpers for the allowlist-style subagent guards
(architecture-reviewer, plan-verifier, test-writer, doc-writer, spec-creator, implementer).

Each guard script imports this module, describes what its agent may write and
which Bash commands it may run, and calls `run(...)`. Exit 2 = deny; stderr is
shown to the agent as the reason. Malformed hook input exits 0 (same convention
as implementation-planner-guard.py).

Bash is checked against an ALLOWLIST: a command is split (quote-aware, shlex)
into `&&`-segments and `|`-pipes; every segment must be an allowed command,
every piped-to command a read-only filter. `;`, `||`, `&`, redirects, `$VAR`,
`$(...)` and backticks outside single quotes are denied.
"""
import json
import os
import re
import shlex
import sys

SECRET_RE = re.compile(r"\.env\b(?!\.example)|secrets\.json")
FILTERS = {"head", "tail", "grep", "rg", "wc", "sort", "uniq"}
GIT_READ = {"diff", "log", "show", "status", "blame", "ls-files", "merge-base", "rev-parse", "grep"}
FIND_WRITE = {"-exec", "-execdir", "-delete", "-ok", "-okdir", "-fprint", "-fprint0", "-fls", "-fprintf"}
ENV_ALLOWED = {"DOCKER_HOST", "TESTCONTAINERS_RYUK_DISABLED"}
TEST_DENIED_ARGS = ("-u", "--update", "--coverage", "--watch", "--ui", "--outputFile", "--outputfile")


class Denied(Exception):
    pass


def resolve(root, path):
    if not path:
        return ""
    path = os.path.expanduser(path)
    if not os.path.isabs(path):
        path = os.path.join(root, path)
    return os.path.realpath(path)


def rel(root, target):
    """Repo-relative POSIX path, or None if outside the repo."""
    if not target or not (target == root or target.startswith(root + os.sep)):
        return None
    return os.path.relpath(target, root).replace(os.sep, "/")


def is_secret(path):
    base = os.path.basename(path)
    return (base.startswith(".env") and base != ".env.example") or path.endswith(
        os.path.join(".devdigest", "secrets.json")
    )


# ---------------------------------------------------------------- Bash allowlist

def _any_arg(args, banned):
    for a in args:
        for b in banned:
            if a == b or a.startswith(b + "="):
                return b
    return None


def base_read(t):
    """Read-only commands every guarded agent may run."""
    c = t[0]
    if c == "git":
        return len(t) > 1 and t[1] in GIT_READ and not _any_arg(t[2:], ("--output",))
    if c in ("ls", "cat", "head", "tail", "wc", "grep", "pwd"):
        return True
    if c == "rg":
        return not _any_arg(t[1:], ("--pre",))  # --pre runs an arbitrary command
    if c == "find":
        return not any(a in FIND_WRITE for a in t[1:])
    return False


def arch_check(t):
    if t in (["pnpm", "arch:check"], ["pnpm", "run", "arch:check"]):
        return True
    if t[:3] == ["pnpm", "exec", "depcruise"]:
        return not _any_arg(t[3:], ("--output-to", "-f", "--init"))
    return False


def test_run(t):
    """Typecheck and test commands (no snapshot update, coverage, watch, build)."""
    if _any_arg(t, TEST_DENIED_ARGS):
        return False
    if t[:2] in (["pnpm", "typecheck"], ["npm", "test"]) or t[:3] == ["npm", "run", "typecheck"]:
        return True
    if t[:2] == ["pnpm", "test"] or t[:3] == ["pnpm", "run", "test"]:
        return True
    if t[:4] == ["pnpm", "exec", "vitest", "run"]:
        return True
    if t[:3] == ["pnpm", "exec", "tsc"]:
        return "--noEmit" in t and not _any_arg(t, ("-b", "--build", "--outDir", "--generateTrace"))
    return False


def check_bash(cmd, root, allowed, allow_env=False, path_cmd=None, start=None):
    if "\n" in cmd or "\r" in cmd:
        raise Denied("multi-line commands are not allowed; run one command at a time.")
    if SECRET_RE.search(cmd):
        raise Denied(".env files and secrets.json are off limits.")
    unquoted = re.sub(r"'[^']*'", "''", cmd)  # text inside single quotes is literal
    if "`" in unquoted or re.search(r"\$[A-Za-z_{(]", unquoted):
        raise Denied("command substitution and $VARIABLES are not allowed (single-quote literal $).")
    scrubbed = re.sub(r"\d?>&\d|\d?>\s*/dev/null", "", cmd)
    try:
        lex = shlex.shlex(scrubbed, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError as e:
        raise Denied(f"cannot parse the command ({e}).")
    if not tokens:
        raise Denied("empty command.")
    punct = set("();<>|&")
    for tok in tokens:
        if tok and set(tok) <= punct and tok not in ("&&", "|"):
            raise Denied(f"shell operator '{tok}' is not allowed (only && and pipes into filters).")

    cwd = start or root
    segment, segments = [], []
    for tok in tokens + ["&&"]:
        if tok == "&&":
            if not segment:
                raise Denied("empty segment around '&&'.")
            segments.append(segment)
            segment = []
        else:
            segment.append(tok)

    for seg in segments:
        pipes, cur = [], []
        for tok in seg + ["|"]:
            if tok == "|":
                if not cur:
                    raise Denied("empty pipe segment.")
                pipes.append(cur)
                cur = []
            else:
                cur.append(tok)
        head, rest = pipes[0], pipes[1:]

        if head[0] == "cd":
            if rest or len(head) != 2:
                raise Denied("use plain 'cd <dir>'.")
            new = os.path.realpath(os.path.join(cwd, os.path.expanduser(head[1])))
            if rel(root, new) is None:
                raise Denied(f"cd outside the repository is not allowed ({head[1]}).")
            cwd = new
            continue

        while head and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", head[0]):
            name, value = head[0].split("=", 1)
            if not allow_env or name not in ENV_ALLOWED:
                raise Denied(f"environment assignment {name}=… is not allowed.")
            if name == "TESTCONTAINERS_RYUK_DISABLED" and value != "true":
                raise Denied("TESTCONTAINERS_RYUK_DISABLED may only be 'true'.")
            head = head[1:]
        if not head:
            raise Denied("bare environment assignment.")

        if not any(fn(head) for fn in allowed) and not (path_cmd and path_cmd(root, cwd, head)):
            raise Denied(f"'{' '.join(head[:3])}' is not on this agent's Bash allowlist.")
        for p in rest:
            if p[0] not in FILTERS:
                raise Denied(f"'{p[0]}' is not an allowed pipe filter ({', '.join(sorted(FILTERS))}).")
            if p[0] == "sort" and _any_arg(p[1:], ("-o", "--output")):
                raise Denied("sort -o writes a file.")


# ---------------------------------------------------------------- entry point

def run(label, bash_allowed, allow_env=False, check_write=None, hint="", agents=(), path_cmd=None):
    """check_write(root, tool, inp, target) -> None or raises Denied; None means all writes denied.
    agents: subagent types this agent may start (needs `Agent|Task` in the hook matcher).
    path_cmd(root, cwd, tokens) -> True if it is an allowed file command; raises Denied for a protected path."""
    try:
        data = json.load(sys.stdin)
    except Exception:
        sys.exit(0)  # never break tool calls on malformed input
    tool = data.get("tool_name", "")
    inp = data.get("tool_input") or {}
    root = os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR") or data.get("cwd") or os.getcwd())
    try:
        if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
            if check_write is None:
                raise Denied(f"{tool} is not allowed.")
            target = resolve(root, inp.get("file_path") or inp.get("notebook_path"))
            if is_secret(target):
                raise Denied("env/secret files are off limits.")
            check_write(root, tool, inp, target)
        elif tool == "Read":
            if is_secret(resolve(root, inp.get("file_path"))):
                raise Denied("reading .env files or secrets.json is not allowed.")
        elif tool in ("Agent", "Task"):
            if inp.get("subagent_type") not in agents:
                raise Denied(f"starting agent '{inp.get('subagent_type') or 'default'}' is not allowed (allowed: {', '.join(agents) or 'none'}).")
        elif tool == "Bash":
            start = os.path.realpath(data.get("cwd") or root)
            check_bash(inp.get("command", ""), root, bash_allowed, allow_env, path_cmd,
                       start if rel(root, start) else root)
    except Denied as e:
        print(f"Blocked ({label}): {e}{(' ' + hint) if hint else ''}", file=sys.stderr)
        sys.exit(2)
    sys.exit(0)
