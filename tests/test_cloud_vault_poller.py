#!/usr/bin/env python3
import importlib.util
import hashlib
import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "cloud-vault-poller.py"
SPEC = importlib.util.spec_from_file_location("cloud_vault_poller", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class CloudVaultPollerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.repo = pathlib.Path(self.temp.name)
        self.env = {
            "CLOUD_VAULT_BASE_URL": "https://vault.example",
            "CLOUD_VAULT_AGENT_ID": "cloudops2",
            "CLOUD_VAULT_AGENT_SECRET": "test-secret-with-more-than-thirty-two-bytes",
        }

    def tearDown(self):
        self.temp.cleanup()

    def task(self, task_type="log_summary", **input_fields):
        return {
            "task_id": "CLOUDOPS-READONLY-001",
            "module_id": "runtime_adapters",
            "task_type": task_type,
            "target_agent_id": "cloudops2",
            "input": {"params": {}, **input_fields},
            "idempotency_key": "cloudops-readonly-001",
            "created_at": "2026-12-19T12:00:00Z",
            "attempt_count": 1,
            "max_attempts": 3,
        }

    def test_only_fixed_readonly_types_and_runtime_scope_are_accepted(self):
        valid = self.task()
        normalized = MODULE.validate_task(valid, "cloudops2", self.repo)
        self.assertEqual(normalized["task_type"], "log_summary")
        self.assertEqual(normalized["timeout_seconds"], 60)
        with self.assertRaisesRegex(ValueError, "task_type_denied"):
            MODULE.validate_task(self.task("arbitrary_shell"), "cloudops2", self.repo)
        bad_scope = self.task()
        bad_scope["module_id"] = "selection_leader"
        with self.assertRaisesRegex(ValueError, "task_module_denied"):
            MODULE.validate_task(bad_scope, "cloudops2", self.repo)

    def test_shell_and_unknown_parameters_are_rejected(self):
        bad = self.task()
        bad["input"]["params"] = {"shell": "echo unsafe"}
        with self.assertRaisesRegex(ValueError, "task_params_denied"):
            MODULE.validate_task(bad, "cloudops2", self.repo)
        bad = self.task()
        bad["input"]["unexpected"] = "value"
        with self.assertRaisesRegex(ValueError, "task_input_fields_denied"):
            MODULE.validate_task(bad, "cloudops2", self.repo)

    def test_repo_audit_requires_exact_local_source_sha_and_allowlisted_subdir(self):
        good = self.task("repo_readonly_audit")
        good["input"] = {
            "params": {"subdir": "scripts"},
            "required_source_sha": "a" * 40,
        }
        with patch.object(MODULE, "current_head", return_value="a" * 40):
            result = MODULE.validate_task(good, "cloudops2", self.repo)
        self.assertEqual(result["params"]["subdir"], "scripts")
        with patch.object(MODULE, "current_head", return_value="b" * 40):
            with self.assertRaisesRegex(ValueError, "task_source_sha_mismatch"):
                MODULE.validate_task(good, "cloudops2", self.repo)
        bad = self.task("repo_readonly_audit")
        bad["input"] = {
            "params": {"subdir": "../../"},
            "required_source_sha": "a" * 40,
        }
        with patch.object(MODULE, "current_head", return_value="a" * 40):
            with self.assertRaisesRegex(ValueError, "task_audit_subdir_denied"):
                MODULE.validate_task(bad, "cloudops2", self.repo)


    def test_poll_claim_execute_complete_and_independent_readback(self):
        task = self.task()
        calls = []
        completed_result = {}

        execute = self.repo / "execute-task.sh"
        execute.write_text("""#!/usr/bin/env bash
set -euo pipefail
TASK_FILE="$1"
REPO="$2"
python3 - "$TASK_FILE" "$REPO" <<'PY'
import json, pathlib, sys
task = json.loads(pathlib.Path(sys.argv[1]).read_text())
receipts = pathlib.Path(sys.argv[2]) / "logs" / "receipts"
receipts.mkdir(parents=True, exist_ok=True)
(receipts / (task["task_id"] + ".json")).write_text(json.dumps({
    "status": "succeeded",
    "output_sha256": "a" * 64,
    "log_ref": "logs/CLOUDOPS-READONLY-001.log"
}))
PY
""", encoding="utf-8")

        def fake_request(base, agent, secret, method, path, payload=None):
            calls.append((method, path, payload))
            if path == "/v1/tasks/claim":
                self.assertEqual(payload["lease_seconds"], 300)
                self.assertEqual(payload["module_id"], "runtime_adapters")
                self.assertEqual(payload["task_types"], sorted(MODULE.ALLOWED_TYPES))
                return {"status": "claimed", "task": task, "lease_token": "L" * 40}
            if path.endswith("/complete"):
                self.assertEqual(payload["lease_token"], "L" * 40)
                self.assertFalse(payload["result"]["side_effects"])
                completed_result.update(payload["result"])
                return {"status": "succeeded"}
            if method == "GET" and path.endswith("/events"):
                canonical = json.dumps(completed_result, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                result_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
                return {"events": [
                    {"event_type": "created", "actor_agent_id": "dispatcher", "detail": {}},
                    {"event_type": "claimed", "actor_agent_id": "cloudops2", "detail": {}},
                    {"event_type": "succeeded", "actor_agent_id": "cloudops2", "detail": {"result_hash": result_hash}},
                ]}
            if method == "GET":
                return {"task": {**task, "status": "succeeded", "result": completed_result, "error_code": None}}
            raise AssertionError("unexpected request")

        with patch.object(MODULE, "request_json", side_effect=fake_request), \
             patch.object(MODULE, "current_head", return_value="a" * 40), \
             patch.object(MODULE, "post_heartbeat"):
            status = MODULE.poll_once(self.repo, self.env)
        self.assertEqual(status, "succeeded")
        self.assertEqual(calls[0][1], "/v1/tasks/claim")
        self.assertTrue(any(x[1].endswith("/complete") for x in calls))
        self.assertTrue(any(x[1].endswith("/events") for x in calls))
        self.assertTrue((self.repo / ".cloudops-local" / "inbox" / "CLOUDOPS-READONLY-001.json").exists())

    def test_acknowledge_and_verify_reconciles_lost_complete_response(self):
        task = self.task()
        result = {
            "summary": "CloudOps read-only log_summary completed",
            "task_type": "log_summary",
            "exit_code": 0,
            "output_sha256": "a" * 64,
            "log_ref": "logs/CLOUDOPS-READONLY-001.log",
            "local_source_sha": "b" * 40,
            "side_effects": False,
        }
        canonical = json.dumps(result, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        result_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        calls = []

        def fake_request(base, agent, secret, method, path, payload=None):
            calls.append((method, path))
            if method == "POST" and path.endswith("/complete"):
                raise TimeoutError("simulated response loss after commit")
            if method == "GET" and path.endswith("/events"):
                return {"events": [
                    {"event_type": "created", "actor_agent_id": "dispatcher", "detail": {}},
                    {"event_type": "claimed", "actor_agent_id": "cloudops2", "detail": {}},
                    {"event_type": "succeeded", "actor_agent_id": "cloudops2", "detail": {"result_hash": result_hash}},
                ]}
            if method == "GET":
                return {"task": {**task, "status": "succeeded", "result": result, "error_code": None}}
            raise AssertionError("unexpected request")

        with patch.object(MODULE, "request_json", side_effect=fake_request):
            MODULE.acknowledge_and_verify(
                "https://vault.example", "cloudops2", "x" * 40, "POST",
                "/v1/tasks/CLOUDOPS-READONLY-001/complete",
                {"lease_token": "L" * 40, "result": result},
                "CLOUDOPS-READONLY-001", task, "succeeded", expected_result=result,
            )
        self.assertEqual(calls, [
            ("POST", "/v1/tasks/CLOUDOPS-READONLY-001/complete"),
            ("GET", "/v1/tasks/CLOUDOPS-READONLY-001"),
            ("GET", "/v1/tasks/CLOUDOPS-READONLY-001/events"),
        ])

    def test_remote_result_hash_mismatch_is_not_accepted_as_receipt(self):
        task = self.task()
        result = {
            "task_type": "log_summary", "exit_code": 0, "output_sha256": "a" * 64,
            "log_ref": "logs/CLOUDOPS-READONLY-001.log", "local_source_sha": "b" * 40,
            "side_effects": False,
        }
        def fake_request(base, agent, secret, method, path, payload=None):
            if path.endswith("/events"):
                return {"events": [
                    {"event_type": "created", "actor_agent_id": "dispatcher", "detail": {}},
                    {"event_type": "claimed", "actor_agent_id": "cloudops2", "detail": {}},
                    {"event_type": "succeeded", "actor_agent_id": "cloudops2", "detail": {"result_hash": "0" * 64}},
                ]}
            return {"task": {**task, "status": "succeeded", "result": result}}
        with patch.object(MODULE, "request_json", side_effect=fake_request):
            with self.assertRaisesRegex(ValueError, "task_result_hash_readback_mismatch"):
                MODULE.verify_task_readback(
                    "https://vault.example", "cloudops2", "x" * 40,
                    "CLOUDOPS-READONLY-001", task, "succeeded", expected_result=result,
                )

    def test_failure_readback_requires_exact_retry_or_dead_letter_state(self):
        for attempts, maximum, expected_status, event_type in (
            (1, 3, "retry_wait", "retried"),
            (3, 3, "dead_letter", "dead_lettered"),
        ):
            with self.subTest(expected_status=expected_status):
                task = self.task()
                task.update({"attempt_count": attempts, "max_attempts": maximum})
                def fake_request(base, agent, secret, method, path, payload=None):
                    if path.endswith("/events"):
                        return {"events": [
                            {"event_type": "created", "actor_agent_id": "dispatcher", "detail": {}},
                            {"event_type": "claimed", "actor_agent_id": "cloudops2", "detail": {}},
                            {"event_type": event_type, "actor_agent_id": "cloudops2",
                             "detail": {"error_code": "EXECUTOR_FAILED", "next_status": expected_status}},
                        ]}
                    return {"task": {**task, "status": expected_status, "error_code": "EXECUTOR_FAILED"}}
                with patch.object(MODULE, "request_json", side_effect=fake_request):
                    MODULE.verify_task_readback(
                        "https://vault.example", "cloudops2", "x" * 40,
                        "CLOUDOPS-READONLY-001", task, expected_status,
                        expected_error_code="EXECUTOR_FAILED",
                    )

    def test_readback_rejects_claim_event_owned_by_another_agent(self):
        task = self.task()
        result = {
            "task_type": "log_summary", "exit_code": 0, "output_sha256": "a" * 64,
            "log_ref": "logs/CLOUDOPS-READONLY-001.log", "local_source_sha": "b" * 40,
            "side_effects": False,
        }
        canonical = json.dumps(result, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        result_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        def fake_request(base, agent, secret, method, path, payload=None):
            if path.endswith("/events"):
                return {"events": [
                    {"event_type": "created", "actor_agent_id": "dispatcher", "detail": {}},
                    {"event_type": "claimed", "actor_agent_id": "other-agent", "detail": {}},
                    {"event_type": "succeeded", "actor_agent_id": "cloudops2", "detail": {"result_hash": result_hash}},
                ]}
            return {"task": {**task, "status": "succeeded", "result": result}}
        with patch.object(MODULE, "request_json", side_effect=fake_request):
            with self.assertRaisesRegex(ValueError, "task_claim_owner_readback_mismatch"):
                MODULE.verify_task_readback(
                    "https://vault.example", "cloudops2", "x" * 40,
                    "CLOUDOPS-READONLY-001", task, "succeeded", expected_result=result,
                )

    def test_post_heartbeat_uses_parent_process_identity_and_real_queue_counts(self):
        for relative in ("tasks", "done", "failed"):
            (self.repo / relative).mkdir(parents=True, exist_ok=True)
        (self.repo / "tasks" / "pending.json").write_text("{}", encoding="utf-8")
        (self.repo / "tasks" / "ignored.txt").write_text("not a task", encoding="utf-8")
        (self.repo / "done" / "done.receipt").write_text("{}", encoding="utf-8")
        (self.repo / "failed" / "failed.receipt").write_text("{}", encoding="utf-8")
        started = "2026-12-20T01:02:03Z"
        identity = "cloudpc-b714260d8c3a-12345"
        with patch.dict(MODULE.os.environ, {
            "CLOUDOPS_RUNNER_PROCESS_STARTED_AT": started,
            "CLOUDOPS_RUNNER_INSTANCE_ID": identity,
        }, clear=False), patch.object(MODULE.subprocess, "run") as publish:
            MODULE.post_heartbeat(
                self.repo, "cloudops2", self.env["CLOUD_VAULT_AGENT_SECRET"],
                self.env["CLOUD_VAULT_BASE_URL"], "none", "idle",
            )
        event_path = self.repo / ".cloudops-local" / "poller-heartbeat.json"
        event = json.loads(event_path.read_text(encoding="utf-8"))
        self.assertEqual(event["instance_id"], identity)
        self.assertEqual(event["process_started_at"], started)
        self.assertEqual(event["queue"], {"pending": 1, "done": 1, "failed": 1})
        self.assertTrue(event["queue_counts_available"])
        self.assertEqual(event["queue_counts_scope"], "local_git_queue")
        self.assertEqual(event["current_task_id"], "none")
        self.assertNotIn(self.env["CLOUD_VAULT_AGENT_SECRET"], event_path.read_text(encoding="utf-8"))
        publish.assert_called_once()


    def test_post_heartbeat_marks_queue_counts_unavailable_on_read_error(self):
        for relative in ("tasks", "done", "failed"):
            (self.repo / relative).mkdir(parents=True, exist_ok=True)
        (self.repo / "tasks" / "pending.json").write_text("{}", encoding="utf-8")
        (self.repo / "done" / "done.receipt").write_text("{}", encoding="utf-8")
        (self.repo / "failed" / "failed.receipt").write_text("{}", encoding="utf-8")
        real_scandir = MODULE.os.scandir
        def guarded_scandir(path):
            if pathlib.Path(path).name == "done":
                raise PermissionError("do not expose path or permission details")
            return real_scandir(path)
        with patch.object(MODULE.os, "scandir", side_effect=guarded_scandir), \
             patch.object(MODULE.subprocess, "run"):
            MODULE.post_heartbeat(
                self.repo, "cloudops2", self.env["CLOUD_VAULT_AGENT_SECRET"],
                self.env["CLOUD_VAULT_BASE_URL"], "none", "idle",
            )
        event_path = self.repo / ".cloudops-local" / "poller-heartbeat.json"
        event = json.loads(event_path.read_text(encoding="utf-8"))
        self.assertEqual(event["queue"], {"pending": 1, "done": None, "failed": 1})
        self.assertFalse(event["queue_counts_available"])
        self.assertEqual(event["queue_counts_scope"], "local_git_queue")
        self.assertEqual(event["last_error_code"], "queue_count_unavailable")

    def test_missing_queue_directories_are_reported_as_empty(self):
        with patch.object(MODULE.subprocess, "run"):
            MODULE.post_heartbeat(
                self.repo, "cloudops2", self.env["CLOUD_VAULT_AGENT_SECRET"],
                self.env["CLOUD_VAULT_BASE_URL"], "none", "idle",
            )
        event = json.loads((self.repo / ".cloudops-local" / "poller-heartbeat.json").read_text(encoding="utf-8"))
        self.assertEqual(event["queue"], {"pending": 0, "done": 0, "failed": 0})
        self.assertTrue(event["queue_counts_available"])
        self.assertEqual(event["last_error_code"], "none")

    def test_empty_queue_is_a_noop(self):
        with patch.object(MODULE, "request_json", return_value={"status": "empty"}) as request:
            self.assertEqual(MODULE.poll_once(self.repo, self.env), "empty")
        request.assert_called_once()


if __name__ == "__main__":
    unittest.main()
