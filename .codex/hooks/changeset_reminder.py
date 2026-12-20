#!/usr/bin/env python3
"""Show an advisory once per material change. Never block Stop."""

import json
from pathlib import Path
import subprocess
import sys


def main():
    payload = json.load(sys.stdin)
    if payload.get("stop_hook_active"):
        return {}
    classifier = Path(__file__).resolve().parents[2] / "scripts/workflow/changeset-check.mjs"
    try:
        result = subprocess.run(
            ["node", str(classifier), "--remind", "--json"],
            cwd=payload.get("cwd") or ".",
            capture_output=True,
            timeout=8,
            check=False,
        )
        report = json.loads(result.stdout)
        if result.returncode == report["exitCode"]:
            if report.get("remind") is False:
                return {}
            if report.get("remind") is True:
                return {"systemMessage": "Review changeset coverage with pnpm changeset:check. Confirm the batch of summaries, packages and bumps before creating any notes."}
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired):
        pass
    return {"systemMessage": "Changeset comparison unavailable. Check pnpm changeset:check."}


if __name__ == "__main__":
    print(json.dumps(main()))
