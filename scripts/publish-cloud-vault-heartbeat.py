#!/usr/bin/env python3
"""Publish a CloudOps Runner heartbeat to the shared Cloud Vault D1 API.

Secrets are read only from process environment. The script verifies the
independent event readback before returning success and never prints payloads,
URLs, signatures, or credentials.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import json
import os
import secrets
import sys
import urllib.request
import uuid
from typing import Any


def compact_json(value: Any) -> bytes:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def build_payload(event: dict[str, Any]) -> dict[str, Any]:
    instance_id = event.get("instance_id")
    occurred_at = event.get("heartbeat_at")
    queue = event.get("queue")
    if not isinstance(instance_id, str) or not instance_id or len(instance_id) > 128:
        raise ValueError("instance_id_invalid")
    if not isinstance(occurred_at, str):
        raise ValueError("heartbeat_at_invalid")
    parsed = dt.datetime.fromisoformat(occurred_at.replace("Z", "+00:00"))
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("heartbeat_timezone_missing")
    if not isinstance(queue, dict):
        raise ValueError("queue_invalid")
    counts = {}
    for key in ("pending", "done", "failed"):
        value = queue.get(key)
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise ValueError("queue_count_invalid")
        counts[key] = value
    current_task = event.get("current_task_id", "none")
    last_error = event.get("last_error_code", "none")
    status = "working" if current_task != "none" else ("idle" if last_error == "none" else "online")
    detail = compact_json({
        "instance_id": instance_id,
        "queue": counts,
        "current_task_id": str(current_task)[:128],
        "last_error_code": str(last_error)[:64],
        "last_poll_at": str(event.get("last_poll_at", ""))[:40],
        "process_started_at": str(event.get("process_started_at", ""))[:40],
    }).decode("utf-8")
    return {
        "session_id": instance_id,
        "provider": "cloudops-control",
        "model_id": "runner-v2.1",
        "model_version": "2.1",
        "status": status,
        "heartbeat_id": f"heartbeat-{uuid.uuid4()}",
        "occurred_at": parsed.astimezone(dt.timezone.utc).isoformat(),
        "detail": detail[:500],
    }


def signed_headers(agent_id: str, secret: str, method: str, path: str, body: bytes,
                   timestamp: str | None = None, nonce: str | None = None) -> dict[str, str]:
    timestamp = timestamp or str(int(dt.datetime.now(dt.timezone.utc).timestamp()))
    nonce = nonce or secrets.token_hex(16)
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
    request = urllib.request.Request(
        base_url.rstrip("/") + path,
        data=body if method.upper() == "POST" else None,
        headers=headers,
        method=method.upper(),
    )
    with urllib.request.urlopen(request, timeout=5) as response:
        raw = response.read(64 * 1024 + 1)
    if len(raw) > 64 * 1024:
        raise ValueError("response_too_large")
    result = json.loads(raw.decode("utf-8"))
    if not isinstance(result, dict):
        raise ValueError("response_invalid")
    return result


def publish(event: dict[str, Any], env: dict[str, str] | None = None) -> None:
    env = env or os.environ
    base_url = env.get("CLOUD_VAULT_BASE_URL", "").rstrip("/")
    agent_id = env.get("CLOUD_VAULT_AGENT_ID", "")
    secret = env.get("CLOUD_VAULT_AGENT_SECRET", "")
    if not base_url.startswith("https://"):
        raise ValueError("vault_https_required")
    if not agent_id or len(agent_id) > 128:
        raise ValueError("vault_agent_id_missing")
    if len(secret) < 32:
        raise ValueError("vault_agent_secret_invalid")
    payload = build_payload(event)
    receipt = request_json(base_url, agent_id, secret, "POST", "/v1/heartbeat", payload)
    readback_path = receipt.get("remote_readback_path")
    expected_hash = receipt.get("canonical_record_hash")
    if not isinstance(readback_path, str) or not readback_path.startswith("/v1/events/") or ".." in readback_path:
        raise ValueError("heartbeat_readback_path_invalid")
    if not isinstance(expected_hash, str) or len(expected_hash) != 64:
        raise ValueError("heartbeat_readback_hash_missing")
    readback = request_json(base_url, agent_id, secret, "GET", readback_path)
    if readback.get("canonical_record_hash") != expected_hash or readback.get("readback_verified") is not True:
        raise ValueError("heartbeat_readback_mismatch")


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: publish-cloud-vault-heartbeat.py <event.json>", file=sys.stderr)
        return 2
    try:
        with open(sys.argv[1], "r", encoding="utf-8") as handle:
            event = json.load(handle)
        if not isinstance(event, dict):
            raise ValueError("event_invalid")
        publish(event)
        print("Cloud Vault heartbeat accepted and independently read back")
        return 0
    except Exception as exc:  # Sanitized: never print exception text or request data.
        print(f"Cloud Vault heartbeat publish failed: {type(exc).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
