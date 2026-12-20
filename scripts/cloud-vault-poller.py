#!/usr/bin/env python3
"""Pull and execute only the fixed read-only CloudOps task types from Cloud Vault.

This adapter never evaluates submitted shell/code. It transforms structured task
inputs into the existing execute-task.sh schema, which routes to fixed
task-types/*.sh executors. All API requests use a dedicated HMAC agent identity.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import json
import os
import pathlib
import re
import secrets
import subprocess
import sys
import time
import urllib.request
from typing import Any

ALLOWED_TYPES = {"readonly_probe", "log_summary", "repo_readonly_audit"}
ALLOWED_MODULE = "runtime_adapters"
ALLOWED_AUDIT_DIRS = {"tasks", "done", "failed", "logs", "task-types", "scripts", "docs", "tests"}
TASK_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")
PARAM_KEYS = {
    "readonly_probe": set(),
    "log_summary": set(),
    "repo_readonly_audit": {"subdir"},
}


def compact_json(value: Any) -> bytes:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def signed_headers(agent_id: str, secret: str, method: str, path: str, body: bytes) -> dict[str, str]:
    timestamp = str(int(time.time()))
    nonce = secrets.token_hex(16)
    body_hash = hashlib.sha256(body).hexdigest()
    canonical = "\n".join((method.upper(), path, timestamp, nonce, body_hash))
    signature = hmac.new(secret.encode("utf-8"), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    return {
        "X-AI-Agent": agent_id,
        "X-AI-Timestamp": timestamp,
        "X-AI-Nonce": nonce,
        "X-AI-Signature": signature,
        "Content-Type": "application/json",
        "Accept": "application/json",
    }


def request_json(base_url: str, agent_id: str, secret: str, method: str,
                 path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    body = compact_json(payload) if payload is not None else b""
    headers = signed_headers(agent_id, secret, method, path, body)
    req = urllib.request.Request(
        base_url.rstrip("/") + path,
        data=body if method.upper() == "POST" else None,
        headers=headers,
        method=method.upper(),
    )
    with urllib.request.urlopen(req, timeout=8) as response:
        raw = response.read(64 * 1024 + 1)
    if len(raw) > 64 * 1024:
        raise ValueError("response_too_large")
    result = json.loads(raw.decode("utf-8"))
    if not isinstance(result, dict):
        raise ValueError("response_invalid")
    return result



def verify_task_readback(base_url: str, agent_id: str, secret: str, task_id: str,
                         claimed_task: dict[str, Any], expected_status: str,
                         expected_result: dict[str, Any] | None = None,
                         expected_error_code: str | None = None) -> None:
    readback = request_json(base_url, agent_id, secret, "GET", f"/v1/tasks/{task_id}")
    remote = readback.get("task")
    if not isinstance(remote, dict) or remote.get("task_id") != task_id:
        raise ValueError("task_status_readback_identity_mismatch")
    for field in ("module_id", "task_type", "attempt_count"):
        if remote.get(field) != claimed_task.get(field):
            raise ValueError(f"task_status_readback_{field}_mismatch")
    if remote.get("status") != expected_status:
        raise ValueError("task_status_readback_mismatch")

    history = request_json(base_url, agent_id, secret, "GET", f"/v1/tasks/{task_id}/events")
    events = history.get("events")
    if not isinstance(events, list) or not events:
        raise ValueError("task_event_readback_missing")
    created_indexes = [i for i, item in enumerate(events)
                       if isinstance(item, dict) and item.get("event_type") == "created"]
    claimed_indexes = [i for i, item in enumerate(events)
                       if isinstance(item, dict) and item.get("event_type") == "claimed"]
    if not created_indexes or not claimed_indexes:
        raise ValueError("task_event_sequence_incomplete")
    last_claim_index = claimed_indexes[-1]
    if created_indexes[0] >= last_claim_index:
        raise ValueError("task_event_sequence_invalid")
    if events[last_claim_index].get("actor_agent_id") != agent_id:
        raise ValueError("task_claim_owner_readback_mismatch")

    terminal_type = {
        "succeeded": "succeeded",
        "retry_wait": "retried",
        "dead_letter": "dead_lettered",
    }.get(expected_status)
    terminal = events[-1]
    if not isinstance(terminal, dict):
        raise ValueError("task_terminal_event_invalid")
    if (terminal.get("event_type") != terminal_type
            or terminal.get("actor_agent_id") != agent_id
            or last_claim_index >= len(events) - 1):
        raise ValueError("task_terminal_event_readback_mismatch")

    if expected_status == "succeeded":
        remote_result = remote.get("result")
        if not isinstance(remote_result, dict) or not isinstance(expected_result, dict):
            raise ValueError("task_result_readback_missing")
        for field in ("task_type", "exit_code", "output_sha256", "log_ref",
                      "local_source_sha", "side_effects"):
            if remote_result.get(field) != expected_result.get(field):
                raise ValueError(f"task_result_readback_{field}_mismatch")
        canonical_result = json.dumps(expected_result, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        expected_hash = hashlib.sha256(canonical_result.encode("utf-8")).hexdigest()
        if terminal.get("detail", {}).get("result_hash") != expected_hash:
            raise ValueError("task_result_hash_readback_mismatch")
    else:
        if remote.get("error_code") != expected_error_code:
            raise ValueError("task_error_code_readback_mismatch")
        if terminal.get("detail", {}).get("error_code") != expected_error_code:
            raise ValueError("task_failure_event_readback_mismatch")


def acknowledge_and_verify(base_url: str, agent_id: str, secret: str, method: str,
                           path: str, payload: dict[str, Any], task_id: str,
                           claimed_task: dict[str, Any], expected_status: str,
                           expected_result: dict[str, Any] | None = None,
                           expected_error_code: str | None = None) -> None:
    # The POST response may be lost after the server commits. Always reconcile
    # with authenticated GET readback instead of blindly posting a second terminal action.
    post_error = None
    try:
        request_json(base_url, agent_id, secret, method, path, payload)
    except Exception as exc:
        post_error = exc
    try:
        verify_task_readback(base_url, agent_id, secret, task_id, claimed_task,
                             expected_status, expected_result, expected_error_code)
    except Exception as readback_error:
        if post_error is not None:
            raise ValueError("task_ack_response_lost_and_readback_unverified") from post_error
        raise readback_error


def current_head(repo_root: pathlib.Path) -> str:
    result = subprocess.run(
        ["git", "-C", str(repo_root), "rev-parse", "HEAD"],
        capture_output=True, text=True, timeout=5, check=False,
    )
    return result.stdout.strip() if result.returncode == 0 else ""


def validate_task(task: dict[str, Any], agent_id: str, repo_root: pathlib.Path) -> dict[str, Any]:
    task_id = task.get("task_id")
    task_type = task.get("task_type")
    module_id = task.get("module_id")
    if not isinstance(task_id, str) or not TASK_ID_RE.fullmatch(task_id):
        raise ValueError("task_id_invalid")
    if module_id != ALLOWED_MODULE:
        raise ValueError("task_module_denied")
    if task_type not in ALLOWED_TYPES:
        raise ValueError("task_type_denied")
    target = task.get("target_agent_id")
    if target not in (None, "", agent_id):
        raise ValueError("task_target_mismatch")
    payload = task.get("input")
    if not isinstance(payload, dict):
        raise ValueError("task_input_invalid")
    allowed_input = {"params", "required_source_sha", "timeout_seconds"}
    if set(payload) - allowed_input:
        raise ValueError("task_input_fields_denied")
    params = payload.get("params", {})
    if not isinstance(params, dict) or set(params) - PARAM_KEYS[task_type]:
        raise ValueError("task_params_denied")
    if task_type == "repo_readonly_audit":
        subdir = params.get("subdir", "")
        if not isinstance(subdir, str) or subdir not in ALLOWED_AUDIT_DIRS:
            raise ValueError("task_audit_subdir_denied")
        required_sha = payload.get("required_source_sha")
        if not isinstance(required_sha, str) or not re.fullmatch(r"[0-9a-f]{40}", required_sha):
            raise ValueError("task_required_source_sha_missing")
        if current_head(repo_root) != required_sha:
            raise ValueError("task_source_sha_mismatch")
    timeout_seconds = payload.get("timeout_seconds", 60)
    if isinstance(timeout_seconds, bool) or not isinstance(timeout_seconds, int):
        raise ValueError("task_timeout_invalid")
    timeout_seconds = max(10, min(timeout_seconds, 120))
    return {
        "task_id": task_id,
        "task_type": task_type,
        "params": params,
        "timeout_seconds": timeout_seconds,
        "created_at": task.get("created_at") or dt.datetime.now(dt.timezone.utc).isoformat(),
        "idempotency_key": task.get("idempotency_key", ""),
    }


def write_task_file(repo_root: pathlib.Path, task_json: dict[str, Any]) -> pathlib.Path:
    inbox = repo_root / ".cloudops-local" / "inbox"
    inbox.mkdir(parents=True, exist_ok=True)
    target = inbox / f"{task_json['task_id']}.json"
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps(task_json, indent=2, ensure_ascii=False), encoding="utf-8")
    os.chmod(temp, 0o600)
    temp.replace(target)
    return target


def post_heartbeat(repo_root: pathlib.Path, agent_id: str, agent_secret: str,
                   base_url: str, task_id: str, status: str) -> None:
    if status not in {"idle", "working"}:
        return
    local_state = repo_root / ".cloudops-local"
    local_state.mkdir(parents=True, exist_ok=True)
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    instance_id = os.getenv("CLOUDOPS_RUNNER_INSTANCE_ID", "").strip()
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", instance_id):
        instance_id = f"cloudops2-{agent_id}"
    process_started_at = os.getenv("CLOUDOPS_RUNNER_PROCESS_STARTED_AT", "").strip()
    try:
        parsed_started = dt.datetime.fromisoformat(process_started_at.replace("Z", "+00:00"))
        if parsed_started.tzinfo is None:
            raise ValueError("runner_process_started_at_requires_timezone")
    except (TypeError, ValueError):
        process_started_at = now

    def count_files(relative: str, json_only: bool = False) -> int | None:
        directory = repo_root / relative
        try:
            with os.scandir(directory) as entries:
                return sum(
                    1 for entry in entries
                    if entry.is_file(follow_symlinks=False)
                    and (not json_only or entry.name.endswith(".json"))
                )
        except FileNotFoundError:
            return 0
        except OSError:
            return None

    queue = {
        "pending": count_files("tasks", json_only=True),
        "done": count_files("done"),
        "failed": count_files("failed"),
    }
    queue_counts_available = all(value is not None for value in queue.values())
    event = {
        "instance_id": instance_id,
        "process_started_at": process_started_at,
        "heartbeat_at": now,
        "last_poll_at": now,
        "queue": queue,
        "queue_counts_available": queue_counts_available,
        "queue_counts_scope": "local_git_queue",
        "current_task_id": task_id if status == "working" else "none",
        "last_error_code": "none" if queue_counts_available else "queue_count_unavailable",
    }
    event_path = local_state / "poller-heartbeat.json"
    event_path.write_text(json.dumps(event), encoding="utf-8")
    os.chmod(event_path, 0o600)
    env = dict(os.environ)
    env.update({
        "CLOUD_VAULT_BASE_URL": base_url,
        "CLOUD_VAULT_AGENT_ID": agent_id,
        "CLOUD_VAULT_AGENT_SECRET": agent_secret,
    })
    helper = pathlib.Path(__file__).with_name("publish-cloud-vault-heartbeat.py")
    subprocess.run(
        [sys.executable, str(helper), str(event_path)],
        env=env, capture_output=True, text=True, timeout=12, check=False,
    )


def poll_once(repo_root: pathlib.Path, env: dict[str, str] | None = None) -> str:
    env = env or os.environ
    base_url = env.get("CLOUD_VAULT_BASE_URL", "").rstrip("/")
    agent_id = env.get("CLOUD_VAULT_AGENT_ID", "")
    secret = env.get("CLOUD_VAULT_AGENT_SECRET", "")
    if not base_url:
        return "disabled"
    if not base_url.startswith("https://") or not agent_id or len(secret) < 32:
        raise ValueError("cloud_vault_credentials_invalid")
    claim = request_json(base_url, agent_id, secret, "POST", "/v1/tasks/claim", {
        "module_id": ALLOWED_MODULE,
        "lease_seconds": 300,
        "task_types": sorted(ALLOWED_TYPES),
    })
    if claim.get("status") == "empty":
        return "empty"
    if claim.get("status") != "claimed" or not isinstance(claim.get("task"), dict):
        raise ValueError("claim_response_invalid")
    task = claim["task"]
    lease_token = claim.get("lease_token")
    if not isinstance(lease_token, str) or len(lease_token) < 16:
        raise ValueError("lease_token_missing")
    task_id = task.get("task_id", "unknown")
    try:
        local_task = validate_task(task, agent_id, repo_root)
        task_file = write_task_file(repo_root, local_task)
        post_heartbeat(repo_root, agent_id, secret, base_url, local_task["task_id"], "working")
        timeout_seconds = local_task["timeout_seconds"] + 20
        result = subprocess.run(
            ["bash", str(repo_root / "execute-task.sh"), str(task_file), str(repo_root)],
            cwd=str(repo_root), capture_output=True, text=True,
            timeout=timeout_seconds, check=False,
        )
        receipt_path = repo_root / "logs" / "receipts" / f"{local_task['task_id']}.json"
        receipt = json.loads(receipt_path.read_text(encoding="utf-8")) if receipt_path.exists() else {}
        if result.returncode == 0 and receipt.get("status") == "succeeded":
            output_sha256 = receipt.get("output_sha256", "")
            log_ref = receipt.get("log_ref", "")
            source_sha = current_head(repo_root)
            if not isinstance(output_sha256, str) or not re.fullmatch(r"[0-9a-f]{64}", output_sha256):
                raise ValueError("local_receipt_output_hash_invalid")
            if not isinstance(log_ref, str) or not log_ref.startswith("logs/") or ".." in pathlib.PurePosixPath(log_ref).parts:
                raise ValueError("local_receipt_log_ref_invalid")
            if not isinstance(source_sha, str) or not re.fullmatch(r"[0-9a-f]{40}", source_sha):
                raise ValueError("local_source_sha_invalid")
            summary = {
                "summary": f"CloudOps read-only {local_task['task_type']} completed",
                "task_type": local_task["task_type"],
                "exit_code": 0,
                "output_sha256": output_sha256,
                "log_ref": log_ref,
                "local_source_sha": source_sha,
                "side_effects": False,
            }
            acknowledge_and_verify(
                base_url, agent_id, secret, "POST",
                f"/v1/tasks/{local_task['task_id']}/complete",
                {"lease_token": lease_token, "result": summary},
                task_id, task, "succeeded", expected_result=summary,
            )
            status = "succeeded"
        else:
            expected_status = "dead_letter" if task.get("attempt_count", 0) >= task.get("max_attempts", 1) else "retry_wait"
            acknowledge_and_verify(
                base_url, agent_id, secret, "POST",
                f"/v1/tasks/{task_id}/fail",
                {"lease_token": lease_token, "error_code": "EXECUTOR_FAILED", "retry_after_seconds": 60},
                task_id, task, expected_status, expected_error_code="EXECUTOR_FAILED",
            )
            status = "failed"
        post_heartbeat(repo_root, agent_id, secret, base_url, "none", "idle")
        return status
    except Exception as exc:
        # Never log task input, lease token, endpoint or credentials.
        raw_code = str(exc)
        error_code = raw_code.upper() if raw_code.startswith("task_") else "CLOUDOPS_POLLER_ERROR"
        try:
            if isinstance(task_id, str) and TASK_ID_RE.fullmatch(task_id):
                request_json(base_url, agent_id, secret, "POST",
                             f"/v1/tasks/{task_id}/fail",
                             {"lease_token": lease_token, "error_code": error_code[:64], "retry_after_seconds": 120})
        except Exception:
            pass
        raise


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: cloud-vault-poller.py <repo_root>", file=sys.stderr)
        return 2
    repo_root = pathlib.Path(sys.argv[1]).resolve()
    try:
        status = poll_once(repo_root)
        if status not in {"disabled", "empty"}:
            print(f"Cloud Vault read-only task state: {status}")
        return 0
    except Exception as exc:
        print(f"Cloud Vault poller failed: {type(exc).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
