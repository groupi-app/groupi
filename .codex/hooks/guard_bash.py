#!/usr/bin/env python3
"""Block shell commands prohibited by the repository's Codex policy."""

import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Optional


# Dispatch only repository script invocations. This hook cannot establish trust
# in a checkout, infer an interactive alias, or authorize a native tool call.
SCRIPT = re.compile(
    r"(?:^|[\s/=;&|(])(?:pnpm|pnpx|npm|yarn|npx|next|turbo|convex|expo|vite)"
    r"(?=\s|$|[;&|)])|\brex\s+run\b|^\s*(?:(?:ba|z)?sh\s+-\w*c|eval\s)"
)
COMMIT_TYPE = r"(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)"
COMMIT_HEADER = re.compile(rf"^{COMMIT_TYPE}(?:\([a-z,]+\))?!?:\s+(.+)$")


def deny(reason: str) -> None:
    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": reason,
                }
            }
        )
    )


def commit_message(command: str) -> Optional[str]:
    conventional = re.search(rf"{COMMIT_TYPE}(?:\([a-z,]+\))?!?:\s+[^\n'\"]+", command)
    if conventional:
        return conventional.group(0).strip()

    quoted = re.search(r"(?:^|\s)-m\s+(['\"])(.*?)\1", command, re.DOTALL)
    if quoted:
        return quoted.group(2).splitlines()[0].strip()
    return None


def main() -> None:
    payload = json.load(sys.stdin)
    tool_input = payload.get("tool_input") or {}
    command = tool_input.get("command") or tool_input.get("cmd") or ""

    if SCRIPT.search(re.sub(r"""['"\\]""", "", command)):
        root = Path(__file__).resolve().parents[2]
        cwd = Path(tool_input.get("workdir") or payload.get("cwd") or Path.cwd())
        if cwd.resolve() != root:
            deny("Check the selected checkout and run repository scripts from its root.")
            return
        try:
            result = subprocess.run(
                ["node", "scripts/workflow/policy.mjs", "--json", "--command", command],
                cwd=root, capture_output=True, text=True, timeout=5, check=False,
            )
            report = json.loads(result.stdout)
            if result.returncode or report["decision"] != "allow":
                deny(report["reason"])
                return
        except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
            deny("Cannot verify repository command policy. Stop and review the checkout.")
            return

    if re.search(r"\bgit\s+commit\b", command):
        message = commit_message(command)
        if message:
            match = COMMIT_HEADER.match(message)
            if not match:
                deny(
                    "Commit messages must use a conventional type: "
                    "type(scope): lowercase description."
                )
                return
            subject = match.group(1)
            if subject[:1].isupper():
                deny("The conventional commit subject must begin with a lowercase character.")
                return
            if len(message) > 100:
                deny(f"The commit header is {len(message)} characters; the maximum is 100.")
                return

    print("{}")


if __name__ == "__main__":
    main()
