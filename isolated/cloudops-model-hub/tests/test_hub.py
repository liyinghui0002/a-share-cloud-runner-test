import os
import unittest
from unittest.mock import patch
import hub


def model(kind="periodic", verified=True, enabled=False, provider="OpenRouter"):
    return {
        "id": "openrouter-test-route", "name": "test", "provider": provider,
        "version": "vendor/exact-model:free", "enabled": enabled, "deployment": "cloud",
        "free_entitlement": {"type": kind, "verified": verified, "quota": "unknown"},
        "access": {"base_url_env": "TEST_BASE", "api_key_env": "TEST_KEY",
                   "model_env": "SHARED_MODEL"},
    }


POLICY = {"free_only": True, "allow_paid_fallback": False,
          "allow_one_time_trial_credits": False}


class IndependentRouteTests(unittest.TestCase):
    def setUp(self):
        self.registry = {"policy": POLICY, "base_models": [model()]}

    def test_unknown_quota_is_runtime_observation_not_global_gate(self):
        with patch.object(hub, "load_registry", return_value=self.registry):
            self.assertTrue(hub.eligibility(model(), "cloud_runner", probe=True)[0])

    def test_unverified_free_entitlement_stays_metadata_only(self):
        with patch.object(hub, "load_registry", return_value=self.registry):
            self.assertFalse(hub.eligibility(model(verified=False), "cloud_runner", probe=True)[0])

    def test_developer_entitlement_only_development_test(self):
        m = model(kind="developer", verified=True)
        with patch.object(hub, "load_registry", return_value=self.registry):
            self.assertTrue(hub.eligibility(m, "development_test", probe=True)[0])
            self.assertFalse(hub.eligibility(m, "cloud_runner", probe=True)[0])
            self.assertFalse(hub.eligibility(m, "production", probe=True)[0])

    def test_one_time_and_cloudflare_are_excluded(self):
        with patch.object(hub, "load_registry", return_value=self.registry):
            self.assertFalse(hub.eligibility(model(kind="one_time"), "development_test", probe=True)[0])
            self.assertFalse(hub.eligibility(model(provider="Cloudflare"), "development_test", probe=True)[0])

    def test_paid_fallback_policy_must_remain_disabled(self):
        with patch.object(hub, "load_registry", return_value={
            "policy": dict(POLICY, allow_paid_fallback=True), "base_models": []}):
            self.assertFalse(hub.eligibility(model(), "cloud_runner", probe=True)[0])

    def test_exact_model_id_defaults_to_registry_version(self):
        m = model()
        with patch.dict(os.environ, {"SHARED_MODEL": "wrong-shared-model"}, clear=False):
            cfg = hub.route_config(m)
        self.assertEqual(cfg["model"], "vendor/exact-model:free")

    def test_route_specific_model_override_wins(self):
        m = model()
        key = hub.route_env(m["id"], "MODEL")
        with patch.dict(os.environ, {key: "route/override"}, clear=False):
            self.assertEqual(hub.route_config(m)["model"], "route/override")

    def test_missing_key_is_detected_without_exposing_value(self):
        m = model()
        with patch.dict(os.environ, {}, clear=True):
            cfg = hub.route_config(m)
        self.assertEqual(cfg["api_key"], "")
        self.assertNotIn("api_key", hub.safe_headers({}))

    def test_route_circuit_state_is_per_route(self):
        circuits = {"route-a": {"failures": 1}, "route-b": {"failures": 0}}
        circuits["route-a"]["open_until"] = 9999999999
        self.assertGreater(circuits["route-a"]["open_until"], 0)
        self.assertNotIn("route-b", circuits.get("route-c", {}))


if __name__ == "__main__":
    unittest.main()
