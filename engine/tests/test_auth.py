"""
Tests for engine/api/auth.py — service-token authentication dependency.

These tests spin up a minimal FastAPI app that uses require_service_token as a
dependency, then send requests via HTTPX's test client to verify behaviour
without touching any external services.
"""
import importlib
import os

import pytest
from fastapi import FastAPI, Depends
from fastapi.testclient import TestClient


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_app(token: str | None) -> TestClient:
    """
    Return a TestClient whose /protected route requires the service token.
    Reloads api.auth each time so _SERVICE_TOKEN reflects the current env.
    """
    if token is not None:
        os.environ["ENGINE_SERVICE_TOKEN"] = token
    else:
        os.environ.pop("ENGINE_SERVICE_TOKEN", None)

    import api.auth as auth_mod
    importlib.reload(auth_mod)

    app = FastAPI()

    @app.get("/protected", dependencies=[Depends(auth_mod.require_service_token)])
    def _protected() -> dict[str, str]:
        return {"ok": "true"}

    @app.get("/health")
    def _health() -> dict[str, str]:
        return {"status": "ok"}

    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def _restore_token() -> None:
    """Restore ENGINE_SERVICE_TOKEN to its conftest value after every test."""
    original = os.environ.get("ENGINE_SERVICE_TOKEN")
    yield
    if original is not None:
        os.environ["ENGINE_SERVICE_TOKEN"] = original
    else:
        os.environ.pop("ENGINE_SERVICE_TOKEN", None)

    # Reload auth so subsequent tests see the restored token.
    import api.auth as auth_mod
    importlib.reload(auth_mod)


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

class TestRequireServiceToken:
    def test_valid_token_is_accepted(self) -> None:
        client = _make_app("super-secret-token")
        resp = client.get("/protected", headers={"Authorization": "Bearer super-secret-token"})
        assert resp.status_code == 200

    def test_wrong_token_returns_401(self) -> None:
        client = _make_app("correct-token")
        resp = client.get("/protected", headers={"Authorization": "Bearer wrong-token"})
        assert resp.status_code == 401

    def test_missing_authorization_header_returns_403(self) -> None:
        # HTTPBearer with auto_error=True returns 403 when the header is absent.
        client = _make_app("some-token")
        resp = client.get("/protected")
        assert resp.status_code == 403

    def test_unconfigured_token_returns_503(self) -> None:
        client = _make_app(None)
        resp = client.get("/protected", headers={"Authorization": "Bearer anything"})
        assert resp.status_code == 503

    def test_unprotected_route_never_checks_token(self) -> None:
        client = _make_app(None)
        resp = client.get("/health")
        assert resp.status_code == 200
