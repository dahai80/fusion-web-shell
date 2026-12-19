import importlib.util
import os
import unittest
from pathlib import Path
from unittest.mock import patch


MODULE_PATH = Path(__file__).with_name("quality_gate_e2e.py")
SPEC = importlib.util.spec_from_file_location("quality_gate_e2e", MODULE_PATH)
QUALITY_GATE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(QUALITY_GATE)


class QualityGateTests(unittest.TestCase):

    def test_partial_sso_configuration_fails_without_password_fallback(self):
        with patch.dict(
            os.environ,
            {"FUSION_QUALITY_IDENTITY_URL": "http://identity.invalid"},
            clear=True,
        ):
            with patch.object(QUALITY_GATE, "api") as api:
                status, session = QUALITY_GATE.admin_session("http://gateway.invalid")
        self.assertEqual(status, 0)
        self.assertIsNone(session)
        api.assert_not_called()

    def test_complete_sso_configuration_exchanges_identity_ticket(self):
        settings = {
            "identity_url": "http://identity.invalid",
            "service_token": "service-token",
            "user_id": "usr_admin",
            "tenant_id": "default",
        }
        with patch.object(QUALITY_GATE, "sso_settings", return_value=settings):
            with patch.object(
                QUALITY_GATE,
                "sso_session",
                return_value=(200, {"token": "shell-token"}),
            ) as exchange:
                status, session = QUALITY_GATE.admin_session("http://gateway.invalid")
        self.assertEqual(status, 200)
        self.assertEqual(session["token"], "shell-token")
        exchange.assert_called_once_with("http://gateway.invalid", "usr_admin", settings)

    def test_harness_completion_rejects_section_sweep_failures(self):
        evidence = QUALITY_GATE.Evidence("test", Path("/tmp"))
        evidence.note("core", "core interaction sweep", False, "connection refused")
        self.assertFalse(QUALITY_GATE.harness_completed(evidence, ""))

    def test_transport_failures_are_recorded_separately(self):
        evidence = QUALITY_GATE.Evidence("test", Path("/tmp"))
        evidence.transport_error("Page.goto: net::ERR_CONNECTION_REFUSED")
        evidence.transport_error("expected selector not found")
        self.assertEqual(len(evidence.http_failures), 1)
        self.assertIn("ERR_CONNECTION_REFUSED", evidence.http_failures[0])

    def test_local_password_login_remains_available_without_sso_configuration(self):
        with patch.dict(os.environ, {}, clear=True):
            with patch.object(
                QUALITY_GATE,
                "api",
                return_value=(200, {"token": "local-token"}),
            ) as api:
                status, session = QUALITY_GATE.admin_session("http://gateway.invalid")
        self.assertEqual(status, 200)
        self.assertEqual(session["token"], "local-token")
        self.assertEqual(api.call_args.args[2], "/api/v1/shell/session")


if __name__ == "__main__":
    unittest.main()
