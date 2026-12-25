#!/usr/bin/env python3
"""Redacted credential guard. No network; no matched values are ever printed.

Default: inspect tracked files in the working tree, including staged additions.
--history: inspect all reachable Git blobs, including historical versions.
This deliberately narrow guard complements GitHub secret scanning; it is not
proof that a repository, release asset, log, or remote service is secret-free.
"""
import argparse
import base64
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

RULES = {
    "google-api-key": re.compile(rb"AIza[0-9A-Za-z_-]{35}"),
    "github-token": re.compile(rb"(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{80,})"),
    "aws-access-key": re.compile(rb"(?:AKIA|ASIA)[0-9A-Z]{16}"),
    "slack-token": re.compile(rb"xox[baprs]-[0-9A-Za-z-]{20,}"),
    "stripe-secret": re.compile(rb"[sr]k_live_[0-9A-Za-z]{16,}"),
    "openai-secret": re.compile(rb"sk-(?:proj-|ant-)?[0-9A-Za-z_-]{32,}"),
    "resend-secret": re.compile(rb"\bre_[0-9A-Za-z]{28,}"),
    "database-credential": re.compile(rb"(?:postgres(?:ql)?|mysql|rediss?)://[^\s:/\"']+:[^\s@/\"']+@"),
    # Match actual PEM material, not code that validates a PEM header string.
    "private-key-material": re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----\s+[A-Za-z0-9+/=\r\n]{64,}-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"),
}
JWT = re.compile(rb"eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]{20,}")
# Only exact, reviewed documentation fixtures. Never exclude entire test files.
FIXTURES = {
    b"AKIAIOSFODNN7EXAMPLE",
    b"postgres://hidden:secret@", b"postgres://host:pass@", b"postgres://user:secret@",
}
SENSITIVE_NAMES = {"google-services.json", "GoogleService-Info.plist", ".env", ".netrc", ".git-credentials"}


def scan_bytes(data):
    findings = set()
    for rule, pattern in RULES.items():
        if any(match.group() not in FIXTURES for match in pattern.finditer(data)):
            findings.add(rule)
    for match in JWT.finditer(data):
        try:
            payload = match.group(1)
            claims = json.loads(base64.urlsafe_b64decode(payload + b"=" * (-len(payload) % 4)))
            if isinstance(claims, dict) and claims.get("role") == "service_role":
                findings.add("supabase-service-role-jwt")
        except (ValueError, TypeError, UnicodeDecodeError):
            pass
    return sorted(findings)


def sensitive_path(path):
    name = Path(path).name
    return name in SENSITIVE_NAMES or name.endswith((".p8", ".jks", ".keystore", ".p12")) or (name.startswith(".env.") and name != ".env.example")


def git(*args):
    return subprocess.check_output(["git", *args])


def working_findings():
    for raw in git("ls-files", "-z").split(b"\0"):
        if not raw:
            continue
        path = os.fsdecode(raw)
        try:
            mode = os.lstat(path).st_mode
        except FileNotFoundError:
            continue  # A tracked deletion is intentional.
        if sensitive_path(path):
            yield path, ["credential-file-tracked"]
        if stat.S_ISREG(mode):
            rules = scan_bytes(Path(path).read_bytes())
            if rules:
                yield path, rules


def history_findings():
    # --all means reachable refs, not dangling objects or GitHub's hidden PR refs.
    objects = git("rev-list", "--objects", "--all").splitlines()
    proc = subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    try:
        for entry in objects:
            sha, _, path = entry.partition(b" ")
            proc.stdin.write(sha + b"\n")
            proc.stdin.flush()
            header = proc.stdout.readline().split()
            if len(header) != 3:
                raise RuntimeError("Unexpected Git batch header")
            size = int(header[2])
            data = proc.stdout.read(size)
            if len(data) != size or proc.stdout.read(1) != b"\n":
                raise RuntimeError("Incomplete Git object read")
            if header[1] != b"blob":
                continue
            rules = scan_bytes(data)
            if sensitive_path(os.fsdecode(path)):
                rules.append("credential-file-in-history")
            if rules:
                yield sha.decode()[:12], sorted(set(rules))
    finally:
        proc.stdin.close()
        proc.stdout.close()
        if proc.wait() != 0:
            raise RuntimeError("Git object reader failed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history", action="store_true")
    args = parser.parse_args()
    root = git("rev-parse", "--show-toplevel").decode().strip()
    os.chdir(root)
    count = 0
    for location, rules in (history_findings() if args.history else working_findings()):
        count += 1
        # JSON-escape filenames so even malicious filenames cannot inject log lines.
        print(json.dumps({"location": location, "rules": rules}))
    print(f"Credential guard: {count} finding locations ({'reachable history' if args.history else 'tracked working files'}). Matched values redacted.")
    return 1 if count else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, RuntimeError, subprocess.SubprocessError):
        print("Credential guard could not complete; failing closed.", file=sys.stderr)
        sys.exit(2)
