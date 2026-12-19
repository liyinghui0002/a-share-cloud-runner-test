#!/usr/bin/env python3
import hashlib
import hmac
import importlib.util
import pathlib
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "publish-cloud-vault-heartbeat.py"
SPEC = importlib.util.spec_from_file_location("cloud_vault_heartbeat", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def sample_event(**overrides):
    event = {
        "instance_id": "runner-instance-001",
        "heartbeat_at": "2026-12-19T12:00:00Z",
        "last_poll_at": "2026-12-19T12:00:00Z",
        "process_started_at": "2026-12-19T11:00:00Z",
        "queue": {"pending": 2, "done": 4, "failed": 1},
        "current_task_id": "none",
        "last_error_code": "none",
    }
    event.update(overrides)
    return event


class CloudVaultHeartbeatTests(unittest.TestCase):
    def test_idle_and_busy_payloads_are_structured(self):
        idle = MODULE.build_payload(sample_event())
        busy = MODULE.build_payload(sample_event(current_task_id="TASK-001"))
        self.assertEqual(idle["status"], "idle")
        self.assertEqual(busy["status"], "working")
        self.assertEqual(idle["provider"], "cloudops-control")
        self.assertTrue(idle["heartbeat_id"].startswith("heartbeat-"))
        self.assertIn('"pending":2', idle["detail"])

    def test_signed_headers_match_canonical_hmac_contract(self):
        body = b'{"ok":true}'
        secret = "test-secret-with-more-than-thirty-two-bytes"
        headers = MODULE.signed_headers(
            "cloudops2", secret, "POST", "/v1/heartbeat", body,
            timestamp="1766145600", nonce="0123456789abcdef",
        )
        canonical = "\n".join((
            "POST", "/v1/heartbeat", "1766145600", "0123456789abcdef",
            hashlib.sha256(body).hexdigest(),
        ))
        expected = hmac.new(secret.encode(), canonical.encode(), hashlib.sha256).hexdigest()
        self.assertEqual(headers["X-AI-Agent"], "cloudops2")
        self.assertEqual(headers["X-AI-Signature"], expected)

    def test_publish_requires_independent_remote_readback(self):
        calls = []
        def fake_request(base, agent, secret, method, path, payload=None):
            calls.append((base, agent, method, path, payload))
            if method == "POST":
                return {
                    "remote_readback_path": "/v1/events/event-001",
                    "canonical_record_hash": "a" * 64,
                }
            return {"canonical_record_hash": "a" * 64, "readback_verified": True}

        env = {
            "CLOUD_VAULT_BASE_URL": "https://vault.example",
            "CLOUD_VAULT_AGENT_ID": "cloudops2",
            "CLOUD_VAULT_AGENT_SECRET": "test-secret-with-more-than-thirty-two-bytes",
        }
        with patch.object(MODULE, "request_json", side_effect=fake_request):
            MODULE.publish(sample_event(), env)
        self.assertEqual([(x[2], x[3]) for x in calls], [
            ("POST", "/v1/heartbeat"), ("GET", "/v1/events/event-001"),
        ])

    def test_publish_fails_closed_on_readback_hash_mismatch(self):
        def fake_request(base, agent, secret, method, path, payload=None):
            if method == "POST":
                return {"remote_readback_path": "/v1/events/event-002", "canonical_record_hash": "b" * 64}
            return {"canonical_record_hash": "c" * 64, "readback_verified": True}
        env = {
            "CLOUD_VAULT_BASE_URL": "https://vault.example",
            "CLOUD_VAULT_AGENT_ID": "cloudops2",
            "CLOUD_VAULT_AGENT_SECRET": "test-secret-with-more-than-thirty-two-bytes",
        }
        with patch.object(MODULE, "request_json", side_effect=fake_request):
            with self.assertRaisesRegex(ValueError, "heartbeat_readback_mismatch"):
                MODULE.publish(sample_event(), env)


if __name__ == "__main__":
    unittest.main()
