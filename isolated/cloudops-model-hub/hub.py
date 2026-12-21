#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Free AI Resource Hub: route-isolated, free-only OpenAI-compatible router."""
import argparse
import json
import os
import sys
import time
import uuid
import urllib.request
import urllib.error
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REGISTRY = ROOT / "registry.json"
LOG_DIR = ROOT / "run_logs"
LEDGER = LOG_DIR / "calls.jsonl"
CIRCUITS = LOG_DIR / "route_circuits.json"
FREE_TYPES = {"permanent", "periodic", "developer"}
PROFILES = {"development_test", "cloud_runner", "production"}
EXCLUDED_PROVIDERS = {"Cloudflare"}

def now():
    return datetime.now(timezone.utc).isoformat()

def load_registry():
    return json.loads(REGISTRY.read_text(encoding="utf-8"))

def route_env(route_id, suffix):
    safe = "".join(c if c.isalnum() else "_" for c in route_id.upper())
    return "HUB_ROUTE_" + safe + "_" + suffix

def route_config(m):
    a = m.get("access") or {}
    rid = m["id"]
    def value(suffix, legacy_env=None, default=""):
        v = os.getenv(route_env(rid, suffix), "")
        if v:
            return v
        if legacy_env and suffix != "MODEL":
            return os.getenv(legacy_env, "")
        return default
    return {
        "base_url": value("BASE_URL", a.get("base_url_env")).rstrip("/"),
        "api_key": value("API_KEY", a.get("api_key_env")),
        # Exact registry version is the default. Shared legacy MODEL envs are
        # deliberately ignored because they silently route sibling models alike.
        "model": value("MODEL", default=m.get("version") or m["id"]),
        "timeout": int(value("TIMEOUT", default="45")),
    }

def eligibility(m, profile="development_test", probe=False):
    if profile not in PROFILES:
        return False, "unknown execution profile"
    provider = m.get("provider", "")
    if provider in EXCLUDED_PROVIDERS:
        return False, "provider excluded by user policy"
    ent = (m.get("free_entitlement") or {})
    kind = ent.get("type")
    if kind == "one_time":
        return False, "one-time credits are excluded"
    if kind not in FREE_TYPES:
        return False, "not an approved recurring/developer free entitlement"
    if ent.get("verified") is not True:
        return False, "free entitlement is unverified; metadata-only until verified"
    if kind == "developer" and profile != "development_test":
        return False, "developer entitlement is development_test only"
    policy = load_registry().get("policy", {})
    if policy.get("free_only") is not True or policy.get("allow_paid_fallback") is not False:
        return False, "free-only / no-paid-fallback policy is not intact"
    if policy.get("allow_one_time_trial_credits") is not False:
        return False, "one-time credit policy is not intact"
    if profile == "production":
        if kind == "developer":
            return False, "developer entitlement cannot serve production"
        if not m.get("production_license_verified", False):
            return False, "production license/entitlement not explicitly verified"
        if m.get("enabled") is not True:
            return False, "route not explicitly production-enabled"
    if not probe and m.get("enabled") is not True:
        return False, "not enabled for normal chat; use isolated probe"
    return True, "eligible; quota/network are runtime observations, no fallback"

def load_circuits():
    try:
        return json.loads(CIRCUITS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}

def save_circuits(data):
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    tmp = CIRCUITS.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(CIRCUITS)

def log_event(event):
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    with LEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n")

def safe_headers(headers):
    names = ("x-ratelimit-limit-requests", "x-ratelimit-remaining-requests",
             "x-ratelimit-reset-requests", "x-ratelimit-limit-tokens",
             "x-ratelimit-remaining-tokens", "retry-after",
             "anthropic-ratelimit-requests-remaining", "openrouter-generation-id")
    return {k: headers.get(k) for k in names if headers.get(k) is not None}

def list_models(profile):
    data = load_registry()
    print("ROUTES | profile=" + profile)
    for m in data.get("base_models", []):
        ok, why = eligibility(m, profile, probe=True)
        cfg = route_config(m)
        secret_ready = bool(cfg["base_url"] and (cfg["api_key"] or m.get("deployment") == "local"))
        print(f'{m["id"]} | {m.get("provider")} | model={cfg["model"]} | probe={"YES" if ok else "NO"} | config={"READY" if secret_ready else "NEEDS_ENV"} | {why}')
    print("\nComposite systems are metadata only until their orchestrators are implemented.")

def call_route(model_id, prompt, profile, probe=False, max_tokens=256):
    data = load_registry()
    matches = [m for m in data.get("base_models", []) if m["id"] == model_id]
    if not matches:
        raise SystemExit("Unknown route id")
    m = matches[0]
    ok, reason = eligibility(m, profile, probe=probe)
    if not ok:
        raise SystemExit("BLOCKED: " + reason + ". No request sent.")
    cfg = route_config(m)
    if not cfg["base_url"] or (not cfg["api_key"] and m.get("deployment") != "local"):
        raise SystemExit("Missing route-specific/provider endpoint or key; no request sent.")
    circuits = load_circuits()
    state = circuits.get(model_id, {})
    if state.get("open_until", 0) > time.time():
        raise SystemExit("ROUTE_CIRCUIT_OPEN: this route is isolated; other routes remain available.")
    run_id = str(uuid.uuid4())
    started = time.monotonic()
    status = None
    returned_model = None
    usage = None
    limits = {}
    error = None
    payload = json.dumps({
        "model": cfg["model"],
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,
        "max_tokens": max_tokens
    }).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if cfg["api_key"]:
        headers["Authorization"] = "Bearer " + cfg["api_key"]
    req = urllib.request.Request(cfg["base_url"] + "/chat/completions",
                                 data=payload, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=cfg["timeout"]) as resp:
            status = resp.status
            limits = safe_headers(resp.headers)
            body = json.loads(resp.read().decode("utf-8"))
        returned_model = body.get("model")
        usage = body.get("usage")
        content = body["choices"][0]["message"].get("content", "")
        circuits.pop(model_id, None)
        save_circuits(circuits)
        print(content)
    except urllib.error.HTTPError as exc:
        status = exc.code
        limits = safe_headers(exc.headers or {})
        error = "http_" + str(exc.code)
        circuits[model_id] = {"failures": int(state.get("failures", 0)) + 1,
                              "open_until": time.time() + min(900, 30 * (2 ** min(int(state.get("failures", 0)), 5))),
                              "last_error": error}
        save_circuits(circuits)
        print("ROUTE_ERROR:", error, file=sys.stderr)
    except Exception as exc:
        error = type(exc).__name__
        circuits[model_id] = {"failures": int(state.get("failures", 0)) + 1,
                              "open_until": time.time() + min(900, 30 * (2 ** min(int(state.get("failures", 0)), 5))),
                              "last_error": error}
        save_circuits(circuits)
        print("ROUTE_ERROR:", error, file=sys.stderr)
    event = {
        "run_id": run_id, "timestamp_utc": now(), "route_id": model_id,
        "provider": m.get("provider"), "requested_model": cfg["model"],
        "returned_model": returned_model, "profile": profile, "probe": probe,
        "http_status": status, "latency_ms": round((time.monotonic()-started)*1000),
        "usage": usage, "rate_limit_headers": limits, "error_class": error
    }
    log_event(event)
    print("RUN_RECEIPT:", json.dumps(event, ensure_ascii=False))
    if error:
        raise SystemExit(2)

def main():
    p = argparse.ArgumentParser(description="Free-only independent model routes")
    sub = p.add_subparsers(dest="cmd", required=True)
    li = sub.add_parser("list")
    li.add_argument("--profile", choices=sorted(PROFILES), default="development_test")
    po = sub.add_parser("probe")
    po.add_argument("--model", required=True)
    po.add_argument("--profile", choices=sorted(PROFILES), default="development_test")
    po.add_argument("--max-tokens", type=int, default=16)
    ch = sub.add_parser("chat")
    ch.add_argument("--model", required=True)
    ch.add_argument("--prompt", required=True)
    ch.add_argument("--profile", choices=sorted(PROFILES), default="development_test")
    ch.add_argument("--max-tokens", type=int, default=256)
    sub.add_parser("status")
    sub.add_parser("policy")
    args = p.parse_args()
    if args.cmd == "list":
        list_models(args.profile)
    elif args.cmd in {"probe", "chat"}:
        prompt = "Reply with exactly: OK" if args.cmd == "probe" else args.prompt
        call_route(args.model, prompt, args.profile, probe=(args.cmd == "probe"),
                   max_tokens=args.max_tokens)
    elif args.cmd == "status":
        print(json.dumps({"ledger": str(LEDGER), "circuits": load_circuits(),
                          "ledger_exists": LEDGER.exists()}, ensure_ascii=False, indent=2))
    else:
        print(json.dumps(load_registry().get("policy", {}), ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
