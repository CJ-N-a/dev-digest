#!/usr/bin/env python3
"""Print compact statistics of one Claude Code session and its subagents.

Usage: transcript_stats.py <session-id>
Read-only. Prints counts, tool names and short file paths, never message text.
"""
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

TOP = 8


def rows(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            try:
                row = json.loads(line)
            except ValueError:
                continue  # the last line may be half-written while the session runs
            if isinstance(row, dict):
                yield row


def describe(name, tool_input):
    """Identify a call by its tool and file; never print commands or prompts."""
    path = tool_input.get("file_path")
    return f"{name} {'/'.join(Path(path).parts[-3:])}" if isinstance(path, str) else None


def analyse(path):
    usage, tools, failed, repeated = {}, Counter(), Counter(), Counter()
    names, times, models = {}, [], set()
    for row in rows(path):
        if row.get("type") not in ("user", "assistant"):
            continue
        if row.get("timestamp"):
            times.append(datetime.fromisoformat(row["timestamp"].replace("Z", "+00:00")))
        message = row.get("message") or {}
        if row["type"] == "assistant":
            # One API message is stored as several rows with the same id: keep one usage.
            if message.get("usage"):
                usage[message.get("id")] = message["usage"]
            if message.get("model"):
                models.add(message["model"])
        content = message.get("content")
        for block in content if isinstance(content, list) else []:
            if not isinstance(block, dict):
                continue
            if block.get("type") == "tool_use" and block.get("id") not in names:
                names[block.get("id")] = block["name"]
                tools[block["name"]] += 1
                label = describe(block["name"], block.get("input") or {})
                if label:
                    repeated[label] += 1
            elif block.get("type") == "tool_result" and block.get("is_error"):
                failed[names.get(block.get("tool_use_id"), "unknown")] += 1

    def total(key):
        return sum(u.get(key) or 0 for u in usage.values())

    return {
        "requests": len(usage),
        "fresh": total("input_tokens"),
        "written": total("cache_creation_input_tokens"),
        "read": total("cache_read_input_tokens"),
        "output": total("output_tokens"),
        "peak": max(
            (
                sum(u.get(k) or 0 for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
                for u in usage.values()
            ),
            default=0,
        ),
        "minutes": (max(times) - min(times)).total_seconds() / 60 if times else 0,
        "models": ", ".join(sorted(models)) or "-",
        "tools": tools,
        "failed": failed,
        "repeated": Counter({k: n for k, n in repeated.items() if n > 2}),
    }


def listing(counter):
    return ", ".join(f"{k} x{n}" for k, n in counter.most_common(TOP)) or "none"


def report(title, s):
    print(f"## {title}")
    print(f"- model: {s['models']}; API requests: {s['requests']}; first to last message: {s['minutes']:.0f} min (includes waiting)")
    print(
        f"- tokens: input {s['fresh']:,}, cache write {s['written']:,}, "
        f"cache read {s['read']:,}, output {s['output']:,}; largest context {s['peak']:,}"
    )
    print(f"- tool calls: {listing(s['tools'])}")
    print(f"- failed or denied calls: {listing(s['failed'])}")
    print(f"- same tool and file more than twice: {listing(s['repeated'])}\n")


def main():
    if len(sys.argv) != 2 or not re.fullmatch(r"[0-9a-fA-F-]{36}", sys.argv[1]):
        sys.exit("usage: transcript_stats.py <session-id>")
    session = sys.argv[1]
    root = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "projects"
    found = sorted(root.glob(f"*/{session}.jsonl"))
    if not found:
        sys.exit(f"no transcript for session {session} in {root}")
    main_file = found[0]
    report("Main session", analyse(main_file))
    for path in sorted((main_file.parent / session / "subagents").rglob("agent-*.jsonl")):
        meta = {}
        meta_file = path.with_suffix(".meta.json")
        if meta_file.exists():
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
            except ValueError:
                pass
        report(f"Subagent {meta.get('agentType', 'unknown')}: {meta.get('description', path.stem)}", analyse(path))


if __name__ == "__main__":
    main()
