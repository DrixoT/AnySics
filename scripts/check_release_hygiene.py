#!/usr/bin/env python3
"""Release-hygiene check for a staged AnySics source snapshot (stdlib only).

Inspects the Git index strictly (never trusting the working tree): verifies
staged `.gitignore` rules without user/system excludes, rejects symlinks,
submodules, merge conflicts, empty indexes, unexpected binaries, invalid UTF-8,
oversized blobs, sensitive paths, and high-confidence credentials, local home
paths, or personal email addresses. Prints only locations and rule names, never
matched values. Run with --self-test to exercise synthetic cases in temp repos.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

# Baseline largest tracked file is backend/uv.lock (~209 KB).
MAX_BLOB_BYTES = 512 * 1024
ALLOWED_BINARY_PATHS = frozenset({"frontend/public/apple-touch-icon.png"})
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"

# Sensitive or generated local paths that staged `.gitignore` must keep out.
IGNORED_PATHS = (
    "backend/anysics.db",
    "backend/anysics.db-wal",
    "backend/anysics.db-shm",
    "backend/anysics.db-journal",
    "backend/e2e-anysics.db",
    "backend/e2e-anysics.db-wal",
    "backend/e2e-anysics.db-shm",
    ".env",
    "backend/.env",
    "frontend/.env.local",
    "frontend/.env.production",
    ".env.local",
    ".env.production",
    ".env.development.local",
    "backend/prod.env",
    ".envrc",
    "backend/anysics.log",
    "logs/app.log",
    "events.jsonl",
    "backend/events.csv",
    "events.tsv",
    "events.json",
    "backend/events.json",
    "trace.zip",
    "frontend/trace.zip",
    "backup.dump",
    "export.tar.gz",
    "capture.har",
    ".mcp.json",
    "backend/certs/private.key",
    "backend/certs/cert.pem",
    "secrets.p12",
    "secrets.pfx",
    ".npmrc",
    "backend/.pypirc",
    ".netrc",
    "frontend/node_modules/pkg/index.js",
    "backend/.venv/bin/python",
    "backend/__pycache__/app.cpython-312.pyc",
    "backend/foo.pyc",
    "backend/.pytest_cache/v/cache/nodeids",
    "backend/.ruff_cache/state",
    "frontend/.vite/deps/chunk.js",
    "frontend/dist/index.html",
    "frontend/tsconfig.tsbuildinfo",
    ".coverage",
    "frontend/test-results/.last-run.json",
    "frontend/playwright-report/index.html",
    "graft/index.md",
    ".superpowers/sdd/ledger.md",
    ".claude/settings.local.json",
    ".codex/config.toml",
    ".aider.chat.history.md",
    ".vscode/settings.json",
    ".idea/workspace.xml",
    ".DS_Store",
)

# Tracked files that must remain unignored (negative ignore controls).
ALLOWED_PATHS = (
    ".env.example",
    "frontend/.env.example",
    "LICENSE",
    "README.md",
    "backend/app/log.py",
    "backend/app/main.py",
    "backend/tests/test_keys.py",
    "frontend/src/app/KeyGate.tsx",
    "frontend/src/app/keyAccess.ts",
    "frontend/src/analyze/api.ts",
    "frontend/playwright.config.ts",
    "frontend/public/apple-touch-icon.png",
    "scenes/01-flat-push.json",
    "docs/plans/2026-10-24-ui-anysics-mvp.md",
    "scripts/check_release_hygiene.py",
    "backend/uv.lock",
    "frontend/pnpm-lock.yaml",
)

SENSITIVE_SUFFIXES = (
    ".db", ".sqlite", ".sqlite3", ".log", ".jsonl", ".ndjson", ".har",
    ".csv", ".tsv", ".dump", ".zip", ".tar.gz", ".tgz",
    ".pem", ".key", ".p12", ".pfx",
    ".pyc", ".pyo", ".tsbuildinfo",
)
SIDECAR_RE = re.compile(r"\.(?:db|sqlite|sqlite3)-(?:wal|shm|journal)$", re.I)
SENSITIVE_NAMES = {".envrc", ".npmrc", ".netrc", ".pypirc", ".ds_store", ".mcp.json", ".coverage"}
SENSITIVE_DIRS = {
    "node_modules", ".venv", "dist", "__pycache__", ".pytest_cache",
    ".mypy_cache", ".ruff_cache", ".vite", ".cache", ".turbo", ".next",
    ".parcel-cache", ".pnpm-store", "coverage", "htmlcov", "test-results",
    "playwright-report", "graft", ".superpowers", ".claude", ".codex",
    ".cursor", ".gemini", ".opencode", ".direnv", ".vscode", ".idea",
    ".continue",
}

CONTENT_RULES = (
    ("Anthropic-looking API key", re.compile(r"sk-ant-[A-Za-z0-9_-]{32,}")),
    ("API key", re.compile(r"sk-(?:proj-)?[A-Za-z0-9_-]{40,}")),
    ("GitHub token", re.compile(r"(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})")),
    ("AWS access key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("Google API key", re.compile(r"AIza[0-9A-Za-z_-]{35}")),
    ("Slack token", re.compile(r"xox[baprs]-[A-Za-z0-9-]{20,}")),
    ("JWT token", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")),
    ("private key block", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")),
    ("generic secret assignment", re.compile(
        r"(?i)\b[A-Z0-9_]*(?:api[_-]?key|anthropic[_-]?key|secret|token|password|passwd|auth[_-]?token|private[_-]?key|service[_-]?role|service[_-]?key)\b"
        r"\s*[:=]\s*(?:[\"'][A-Za-z0-9_\-./+=]{20,}[\"']|[A-Za-z0-9_\-./+=]{20,}(?=\s|$|#|[,;)\]`]))"
    )),
    ("local home path", re.compile(r"(?<![\w.])/(?:Users|home|Volumes)/[A-Za-z0-9._-]+")),
    ("Windows user path", re.compile(r"\b[A-Za-z]:\\Users\\[^\\\s]+")),
    ("personal tool path", re.compile(r"~/\.(?:claude|codex|ssh|aws|config|gnupg|kube|docker)\b")),
)
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}")
ALLOWED_EMAIL_DOMAINS = {"example.com", "example.org", "example.net", "users.noreply.github.com", "noreply.github.com"}


@dataclass(frozen=True)
class StagedEntry:
    mode: str
    sha: str
    stage: int
    path: str


def clean_git_env() -> dict[str, str]:
    env = dict(os.environ)
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_CONFIG_GLOBAL"] = os.devnull
    return env


def run_git(repo: Path, *args: str, input_bytes: bytes | None = None) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", *args],
        cwd=repo,
        input=input_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=clean_git_env(),
    )


def resolve_repo_root(start: Path) -> Path:
    result = run_git(start, "rev-parse", "--show-toplevel")
    if result.returncode != 0:
        raise RuntimeError("not inside a git repository")
    return Path(result.stdout.decode("utf-8").strip())


def path_problem(path: str) -> str | None:
    """Return why a staged path looks sensitive, or None."""
    normalized = path.replace("\\", "/")
    name = normalized.rsplit("/", 1)[-1]
    low = name.lower()
    if low == ".env.example":
        return None
    if low == ".env" or low.startswith(".env.") or low.endswith(".env"):
        return "environment file"
    if low in SENSITIVE_NAMES or low.startswith(".coverage."):
        return "local credential/config/coverage file"
    if low.startswith(".aider"):
        return "local agent history"
    if low == "events.json" or (low.startswith(("events-", "events_")) and low.endswith(".json")):
        return "event dump"
    if low.startswith("id_rsa") or low.startswith("id_ed25519"):
        return "SSH key"
    if low.endswith(SENSITIVE_SUFFIXES):
        return "local state/log/key/artifact file"
    if SIDECAR_RE.search(low):
        return "SQLite sidecar"
    for segment in normalized.split("/")[:-1]:
        if segment in SENSITIVE_DIRS:
            return f"local/cache directory ({segment})"
    return None


def scan_text(text: str) -> list[tuple[str, int]]:
    """Return (rule, 1-based line) hits for high-confidence sensitive content."""
    hits: list[tuple[str, int]] = []
    for rule, pattern in CONTENT_RULES:
        for match in pattern.finditer(text):
            hits.append((rule, text.count("\n", 0, match.start()) + 1))
    for match in EMAIL_RE.finditer(text):
        domain = match.group(0).rsplit("@", 1)[1].lower()
        if domain not in ALLOWED_EMAIL_DOMAINS and not domain.endswith(".example"):
            hits.append(("email address", text.count("\n", 0, match.start()) + 1))
    return sorted(set(hits), key=lambda item: (item[1], item[0]))


def staged_entries(repo: Path) -> tuple[list[StagedEntry], list[str]]:
    """Read exact staged modes, SHAs, stages and NUL-separated paths from the index."""
    result = run_git(repo, "ls-files", "--cached", "--stage", "-z")
    if result.returncode != 0:
        raise RuntimeError("git ls-files --cached --stage -z failed")
    entries: list[StagedEntry] = []
    errors: list[str] = []
    for raw in result.stdout.split(b"\0"):
        if not raw:
            continue
        tab = raw.find(b"\t")
        if tab < 0:
            errors.append("unparseable staged index entry")
            continue
        header_parts = raw[:tab].decode("ascii", "strict").split(" ")
        if len(header_parts) != 3:
            errors.append("unparseable staged index header")
            continue
        mode, sha, stage_str = header_parts
        try:
            path = raw[tab + 1 :].decode("utf-8", "strict")
            stage = int(stage_str)
        except (UnicodeDecodeError, ValueError):
            errors.append(f"non-UTF-8 or invalid staged index entry ({sha[:12]})")
            continue
        entries.append(StagedEntry(mode=mode, sha=sha, stage=stage, path=path))
    return entries, errors


def blob_sizes(repo: Path, shas: list[str]) -> dict[str, tuple[str, int]]:
    """Query git object types and byte sizes before loading any blob bytes."""
    if not shas:
        return {}
    unique_shas = list(dict.fromkeys(shas))
    payload = ("\n".join(unique_shas) + "\n").encode("ascii")
    result = run_git(repo, "cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)", input_bytes=payload)
    if result.returncode != 0:
        raise RuntimeError("git cat-file --batch-check failed")
    info: dict[str, tuple[str, int]] = {}
    for line in result.stdout.decode("ascii", "replace").splitlines():
        parts = line.split(" ")
        if len(parts) == 3 and parts[1] != "missing":
            try:
                info[parts[0]] = (parts[1], int(parts[2]))
            except ValueError:
                pass
    return info


def read_staged_blob(repo: Path, sha: str) -> bytes | None:
    result = run_git(repo, "cat-file", "blob", sha)
    if result.returncode != 0:
        return None
    return result.stdout


def check_staged_gitignore(repo: Path, entries: list[StagedEntry], sizes: dict[str, tuple[str, int]]) -> list[str]:
    """Evaluate ignore rules strictly from staged `.gitignore` blobs in an isolated temp repo."""
    ignore_entries = [
        e for e in entries
        if e.stage == 0 and e.mode in ("100644", "100755") and e.path.rsplit("/", 1)[-1] == ".gitignore"
    ]
    if not any(e.path == ".gitignore" for e in ignore_entries):
        return ["root .gitignore is not staged in the index"]

    with tempfile.TemporaryDirectory(prefix="anysics-ignore-") as tmp_str:
        tmp = Path(tmp_str)
        init = run_git(tmp, "init", "-q")
        if init.returncode != 0:
            raise RuntimeError("failed to initialize temporary git repo for ignore check")
        exclude_file = tmp / ".git" / "info" / "exclude"
        if exclude_file.exists():
            exclude_file.write_bytes(b"")

        for e in ignore_entries:
            obj = sizes.get(e.sha)
            if obj is None or obj[0] != "blob" or obj[1] > MAX_BLOB_BYTES:
                return [f"staged {e.path} is unreadable or oversized"]
            data = read_staged_blob(repo, e.sha)
            if data is None:
                return [f"could not read staged {e.path}"]
            dest = tmp / e.path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)

        probe_paths = IGNORED_PATHS + ALLOWED_PATHS
        stdin_bytes = ("\0".join(probe_paths) + "\0").encode("utf-8")
        res = run_git(
            tmp,
            "-c", f"core.excludesFile={os.devnull}",
            "check-ignore", "--no-index", "-z", "--stdin",
            input_bytes=stdin_bytes,
        )
        if res.returncode not in (0, 1):
            raise RuntimeError("git check-ignore failed on staged .gitignore rules")
        ignored = {p for p in res.stdout.decode("utf-8", "strict").split("\0") if p}

    failures: list[str] = []
    for path in IGNORED_PATHS:
        if path not in ignored:
            failures.append(f"required local path is not ignored by staged .gitignore: {path}")
    for path in ALLOWED_PATHS:
        if path in ignored:
            failures.append(f"source path is unexpectedly ignored by staged .gitignore: {path}")
    return failures


def check_repo(repo: Path) -> tuple[list[str], int]:
    """Check the staged Git index of `repo`. Returns (failures, staged_entry_count)."""
    entries, failures = staged_entries(repo)
    if not entries:
        failures.append("staged index is empty")
        return failures, 0

    regular_shas = [e.sha for e in entries if e.mode in ("100644", "100755")]
    sizes = blob_sizes(repo, regular_shas)

    failures.extend(check_staged_gitignore(repo, entries, sizes))

    for e in entries:
        if e.stage != 0:
            failures.append(f"conflicted/unmerged index entry (stage {e.stage}): {e.path}")
            continue
        if e.mode == "120000":
            failures.append(f"staged symlink: {e.path}")
            continue
        if e.mode == "160000":
            failures.append(f"staged submodule/gitlink: {e.path}")
            continue
        if e.mode not in ("100644", "100755"):
            failures.append(f"unexpected staged file mode {e.mode}: {e.path}")
            continue

        problem = path_problem(e.path)
        if problem:
            failures.append(f"staged {problem}: {e.path}")

        obj = sizes.get(e.sha)
        if obj is None or obj[0] != "blob":
            failures.append(f"unreadable staged blob: {e.path}")
            continue
        if obj[1] > MAX_BLOB_BYTES:
            failures.append(f"oversized staged blob ({obj[1]} > {MAX_BLOB_BYTES} bytes): {e.path}")
            continue

        data = read_staged_blob(repo, e.sha)
        if data is None:
            failures.append(f"unreadable staged blob: {e.path}")
            continue
        if len(data) > MAX_BLOB_BYTES:
            failures.append(f"oversized staged blob ({len(data)} > {MAX_BLOB_BYTES} bytes): {e.path}")
            continue

        if e.path in ALLOWED_BINARY_PATHS:
            if not (data.startswith(PNG_MAGIC) and b"IEND" in data[-16:]):
                failures.append(f"unexpected non-PNG binary at allowlisted asset path: {e.path}")
            continue

        if b"\0" in data:
            failures.append(f"unexpected binary/NUL bytes: {e.path}")
            continue

        try:
            text = data.decode("utf-8", "strict")
        except UnicodeDecodeError:
            failures.append(f"invalid UTF-8: {e.path}")
            continue

        for rule, line in scan_text(text):
            failures.append(f"{e.path}:{line}: {rule}")

    return failures, len(entries)


def _init_temp_repo(base: Path, gitignore_text: str) -> Path:
    repo = base / "repo"
    repo.mkdir()
    assert run_git(repo, "init", "-q").returncode == 0
    (repo / ".gitignore").write_text(gitignore_text, encoding="utf-8")
    assert run_git(repo, "add", ".gitignore").returncode == 0
    return repo


def run_selftest() -> None:
    synth_jwt = ".".join([
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
        "eyJzdWIiOiJzeW50aGV0aWMtdXNlciJ9",
        "c3ludGhldGljX3NpZ25hdHVyZV92YWx1ZQ",
    ])
    positives = {
        "Anthropic-looking API key": "sk-ant-" + "api03-" + "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdEf",
        "JWT token": synth_jwt,
        "private key block": "-----BEGIN " + "RSA PRIVATE KEY-----",
        "generic secret assignment": "ANYSICS_" + "ANTHROPIC_KEY=" + "synthetic_long_unquoted_value_123456",
        "local home path": "/Us" + "ers/alice/project",
        "email address": "alice" + "@" + "gmail.com",
    }
    for expected_rule, sample in positives.items():
        rules = {rule for rule, _ in scan_text(sample)}
        if expected_rule not in rules:
            raise AssertionError(f"self-test failed to flag synthetic {expected_rule}")

    unquoted_api = "API_" + "KEY=" + "synthetic_unquoted_token_0123456789"
    if "generic secret assignment" not in {r for r, _ in scan_text(unquoted_api)}:
        raise AssertionError("self-test failed to flag unquoted API key assignment")

    safe_samples = (
        "sk-ant-test",
        "sk-ant-server",
        "sk-ant-api03-abc_DEF-123",
        "sk-ant-...",
        "ANYSICS_ANTHROPIC_KEY=sk-ant-...",
        "ANYSICS_ANTHROPIC_KEY=sk-ant-server",
        "/api/check",
        "dev" + "@" + "example.com",
        "README.md",
        "backend/app/log.py",
    )
    for sample in safe_samples:
        if scan_text(sample):
            raise AssertionError(f"self-test flagged safe synthetic sample: {sample}")

    path_positives = (
        "backend/anysics.db-wal", "backend/anysics.db-shm", "frontend/.env.production",
        "frontend/.env.local", ".env", "backend/e2e-anysics.db-shm", "logs/app.log",
        "events.jsonl", "backend/events.csv", "events.tsv", "events.json",
        "trace.zip", "frontend/trace.zip", ".mcp.json", "secrets.pfx",
        "backup.dump", "export.tar.gz", ".aider.chat.history.md", ".coverage",
        "backend/foo.pyc", "frontend/tsconfig.tsbuildinfo", "capture.har",
        "certs/key.pem", ".claude/settings.json", "node_modules/pkg/index.js", ".DS_Store",
    )
    for path in path_positives:
        if path_problem(path) is None:
            raise AssertionError(f"self-test failed to classify sensitive path: {path}")

    path_negatives = (
        "LICENSE", "README.md", ".env.example", "frontend/.env.example", "backend/app/log.py",
        "frontend/src/app/keyAccess.ts", "backend/tests/test_keys.py",
        "frontend/public/apple-touch-icon.png",
        "scenes/01-flat-push.json", "scripts/check_release_hygiene.py",
    )
    for path in path_negatives:
        if path_problem(path) is not None:
            raise AssertionError(f"self-test misclassified safe path: {path}")

    # Temp-repo integration tests for staged-index integrity (A1/A2/A3).
    strict_gitignore = (Path(__file__).resolve().parent.parent / ".gitignore").read_text("utf-8")
    valid_png = PNG_MAGIC + b"\x00\x00\x00\x00IEND\xaeB`\x82"

    # 1. Clean staged repo with allowlisted PNG passes.
    with tempfile.TemporaryDirectory(prefix="anysics-st-clean-") as d:
        repo = _init_temp_repo(Path(d), strict_gitignore)
        (repo / "README.md").write_text("# Synthetic\n", encoding="utf-8")
        icon = repo / "frontend/public/apple-touch-icon.png"
        icon.parent.mkdir(parents=True, exist_ok=True)
        icon.write_bytes(valid_png)
        assert run_git(repo, "add", "README.md", "frontend/public/apple-touch-icon.png").returncode == 0
        fails, count = check_repo(repo)
        assert not fails and count == 3, f"clean temp repo failed: {fails}"

    # 2. Staged secret then clean worktree MUST fail.
    with tempfile.TemporaryDirectory(prefix="anysics-st-secret-") as d:
        repo = _init_temp_repo(Path(d), strict_gitignore)
        f = repo / "README.md"
        f.write_text("token=" + synth_jwt + "\n", encoding="utf-8")
        assert run_git(repo, "add", "README.md").returncode == 0
        f.write_text("# Clean worktree\n", encoding="utf-8")
        fails, _ = check_repo(repo)
        assert any("JWT token" in x for x in fails), f"staged secret bypassed: {fails}"

    # 3. Weak staged .gitignore then strict working .gitignore MUST fail.
    with tempfile.TemporaryDirectory(prefix="anysics-st-ignore-") as d:
        repo = _init_temp_repo(Path(d), "*.log\n")
        (repo / ".gitignore").write_text(strict_gitignore, encoding="utf-8")
        fails, _ = check_repo(repo)
        assert any("not ignored by staged .gitignore" in x for x in fails), f"weak staged .gitignore bypassed: {fails}"

    # 4. Symlink, submodule, conflict, empty index, binary, invalid UTF-8, oversize MUST fail.
    with tempfile.TemporaryDirectory(prefix="anysics-st-empty-") as d:
        repo = Path(d) / "repo"
        repo.mkdir()
        assert run_git(repo, "init", "-q").returncode == 0
        fails, _ = check_repo(repo)
        assert any("empty" in x for x in fails), f"empty index bypassed: {fails}"

    with tempfile.TemporaryDirectory(prefix="anysics-st-link-") as d:
        repo = _init_temp_repo(Path(d), strict_gitignore)
        (repo / "target.txt").write_text("ok\n", encoding="utf-8")
        (repo / "link.txt").symlink_to("target.txt")
        assert run_git(repo, "add", "link.txt").returncode == 0
        fails, _ = check_repo(repo)
        assert any("symlink" in x for x in fails), f"symlink bypassed: {fails}"

    with tempfile.TemporaryDirectory(prefix="anysics-st-sub-") as d:
        repo = _init_temp_repo(Path(d), strict_gitignore)
        assert run_git(repo, "update-index", "--add", "--cacheinfo", f"160000,{'1'*40},submod").returncode == 0
        fails, _ = check_repo(repo)
        assert any("submodule" in x for x in fails), f"submodule bypassed: {fails}"

    with tempfile.TemporaryDirectory(prefix="anysics-st-conflict-") as d:
        repo = _init_temp_repo(Path(d), strict_gitignore)
        sha = run_git(repo, "hash-object", "-w", "--stdin", input_bytes=b"hello\n").stdout.decode().strip()
        index_line = f"100644 {sha} 2\tconflict.txt\n".encode("ascii")
        assert run_git(repo, "update-index", "--index-info", input_bytes=index_line).returncode == 0
        fails, _ = check_repo(repo)
        assert any("conflicted" in x for x in fails), f"conflict bypassed: {fails}"

    with tempfile.TemporaryDirectory(prefix="anysics-st-bin-") as d:
        repo = _init_temp_repo(Path(d), strict_gitignore)
        (repo / "data.bin").write_bytes(b"abc\x00def")
        (repo / "badutf8.txt").write_bytes(b"\xff\xfe\xfd")
        (repo / "huge.txt").write_bytes(b"a" * (MAX_BLOB_BYTES + 1))
        assert run_git(repo, "add", "data.bin", "badutf8.txt", "huge.txt").returncode == 0
        fails, _ = check_repo(repo)
        assert any("binary/NUL" in x for x in fails), f"binary bypassed: {fails}"
        assert any("invalid UTF-8" in x for x in fails), f"invalid UTF-8 bypassed: {fails}"
        assert any("oversized" in x for x in fails), f"oversize bypassed: {fails}"

    print("OK: synthetic self-test passed (staged-index integrity, sensitive samples flagged, placeholders allowed)")


def main(argv: list[str]) -> int:
    if argv not in ([], ["--self-test"]):
        print("usage: check_release_hygiene.py [--self-test]", file=sys.stderr)
        return 2

    if argv == ["--self-test"]:
        run_selftest()
        return 0

    try:
        repo = resolve_repo_root(Path.cwd())
        failures, count = check_repo(repo)
    except RuntimeError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1

    print(
        f"OK: release hygiene checks passed ({count} staged files, "
        f"{len(IGNORED_PATHS)} ignored-path checks, {len(ALLOWED_PATHS)} allowed-path checks)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
