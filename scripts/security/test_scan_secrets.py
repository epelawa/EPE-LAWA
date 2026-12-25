import base64
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from scan_secrets import scan_bytes, sensitive_path

SCRIPT = Path(__file__).with_name("scan_secrets.py").resolve()


class CredentialGuardTests(unittest.TestCase):
    def test_google_key_red_flag(self):
        self.assertIn("google-api-key", scan_bytes(b"AIza" + b"A" * 35))

    def test_service_role_but_not_public_anon_jwt(self):
        def token(role):
            payload = base64.urlsafe_b64encode(json.dumps({"role": role}).encode()).rstrip(b"=")
            return b"eyJhbGciOiJIUzI1NiJ9." + payload + b"." + b"x" * 43
        self.assertEqual(scan_bytes(token("anon")), [])
        self.assertEqual(scan_bytes(token("service_role")), ["supabase-service-role-jwt"])

    def test_real_private_material_not_header_validation_code(self):
        start, end = b"-----BEGIN ", b"-----END "
        self.assertEqual(scan_bytes(start + b"PRIVATE KEY-----"), [])
        pem = start + b"PRIVATE KEY-----\n" + b"A" * 100 + b"\n" + end + b"PRIVATE KEY-----"
        self.assertIn("private-key-material", scan_bytes(pem))

    def test_only_exact_documented_fixture_is_excluded(self):
        fixture = b"AKIA" + b"IOSFODNN7EXAMPLE"
        self.assertEqual(scan_bytes(fixture), [])
        self.assertIn("aws-access-key", scan_bytes(b"AKIA" + b"B" * 16))

    def test_database_and_provider_tokens(self):
        for value, expected in [
            (b"postgres://" + b"real:long-password@host/db", "database-credential"),
            (b"ghp_" + b"x" * 36, "github-token"),
            (b"sk_live_" + b"x" * 24, "stripe-secret"),
            (b"re_" + b"x" * 32, "resend-secret"),
        ]:
            self.assertIn(expected, scan_bytes(value))

    def test_sensitive_filenames(self):
        for path in ("a/google-services.json", "a/.env.production", "a/key.p8", "a/store.jks"):
            self.assertTrue(sensitive_path(path))
        for path in ("a/.env.example", "a/config.ts", "a/.environment.md"):
            self.assertFalse(sensitive_path(path))

    def test_worktree_history_deletion_and_redacted_output(self):
        secret = "AIza" + "Q" * 35
        with tempfile.TemporaryDirectory() as tmp:
            def git(*args):
                return subprocess.run(["git", *args], cwd=tmp, check=True, capture_output=True)
            def run(*args):
                return subprocess.run(["python3", str(SCRIPT), *args], cwd=tmp, capture_output=True, text=True)
            git("init")
            git("config", "user.name", "Credential guard fixture")
            git("config", "user.email", "fixture@example.invalid")
            path = Path(tmp, "fixture.txt")
            path.write_text("line one\nline two\n" + secret)
            git("add", ".")
            git("commit", "-m", "test fixture")
            result = run()
            self.assertEqual(result.returncode, 1)
            self.assertIn("google-api-key", result.stdout)
            self.assertNotIn(secret, result.stdout + result.stderr)
            path.unlink()
            self.assertEqual(run().returncode, 0)
            result = run("--history")
            self.assertEqual(result.returncode, 1)
            self.assertIn("google-api-key", result.stdout)
            self.assertNotIn(secret, result.stdout + result.stderr)
            # An innocuous-looking filename is not required for the filename guard.
            Path(tmp, "google-services.json").write_text("{}")
            git("add", ".")
            self.assertIn("credential-file-tracked", run().stdout)

    def test_no_git_repo_fails_closed_without_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = subprocess.run(["python3", str(SCRIPT)], cwd=tmp, capture_output=True, text=True)
            self.assertEqual(result.returncode, 2)
            self.assertIn("failing closed", result.stderr)


if __name__ == "__main__":
    unittest.main()
