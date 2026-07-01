"""
Tests for engine/api/sandbox.py

sandbox_manager is provided by the conftest workspaces stub.
ingestion_service and database_service are patched per-fixture.
"""
import importlib
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

TOKEN_HEADER = {"Authorization": "Bearer test-token"}


# ---------------------------------------------------------------------------
# Fixture
# ---------------------------------------------------------------------------

@pytest.fixture()
def client() -> TestClient:
    with (
        patch("services.ingestion_service.ingestion_service") as mock_ingest,
        patch("services.database_service.database_service") as mock_db,
    ):
        mock_ingest.ensure_repository = MagicMock(return_value="/tmp/repo")
        mock_ingest.delete_repository = MagicMock()
        mock_db.get_repository_clone_info = AsyncMock(
            return_value={"url": "https://github.com/alice/repo"}
        )

        # Reload api.auth so _SERVICE_TOKEN reflects the env var from conftest.
        import api.auth as auth_mod
        importlib.reload(auth_mod)

        from api import sandbox  # noqa: PLC0415
        importlib.reload(sandbox)

        app = FastAPI()
        app.include_router(sandbox.router, prefix="/sandbox")
        yield TestClient(app, raise_server_exceptions=False)


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

class TestSandboxCreate:
    def test_create_succeeds_with_valid_token(self, client: TestClient) -> None:
        # The conftest stub has available=True and create_sandbox returns a truthy MagicMock.
        resp = client.post(
            "/sandbox/create",
            json={"repo_id": "repo-1", "repo_path": "/tmp/repo"},
            headers=TOKEN_HEADER,
        )
        assert resp.status_code == 200
        assert resp.json()["status"] == "success"

    def test_create_fails_without_token(self, client: TestClient) -> None:
        resp = client.post(
            "/sandbox/create",
            json={"repo_id": "repo-1", "repo_path": "/tmp/repo"},
        )
        assert resp.status_code == 403

    def test_create_returns_503_when_docker_unavailable(self, client: TestClient) -> None:
        import workspaces.sandbox_manager as sm_mod
        original = sm_mod.sandbox_manager.available
        sm_mod.sandbox_manager.available = False
        try:
            resp = client.post(
                "/sandbox/create",
                json={"repo_id": "repo-1", "repo_path": "/tmp/repo"},
                headers=TOKEN_HEADER,
            )
            assert resp.status_code == 503
        finally:
            sm_mod.sandbox_manager.available = original

    def test_create_returns_500_when_sandbox_creation_fails(self, client: TestClient) -> None:
        import workspaces.sandbox_manager as sm_mod
        original_create = sm_mod.sandbox_manager.create_sandbox
        original_avail = sm_mod.sandbox_manager.available
        sm_mod.sandbox_manager.available = True
        sm_mod.sandbox_manager.create_sandbox = MagicMock(return_value=False)
        try:
            resp = client.post(
                "/sandbox/create",
                json={"repo_id": "repo-1", "repo_path": "/tmp/repo"},
                headers=TOKEN_HEADER,
            )
            assert resp.status_code == 500
        finally:
            sm_mod.sandbox_manager.create_sandbox = original_create
            sm_mod.sandbox_manager.available = original_avail


class TestSandboxStop:
    def test_stop_succeeds(self, client: TestClient) -> None:
        resp = client.post("/sandbox/repo-1/stop", headers=TOKEN_HEADER)
        assert resp.status_code == 200
        assert resp.json()["status"] == "success"

    def test_stop_requires_token(self, client: TestClient) -> None:
        resp = client.post("/sandbox/repo-1/stop")
        assert resp.status_code == 403


class TestSandboxStatus:
    def test_status_not_found_when_no_container(self, client: TestClient) -> None:
        import workspaces.sandbox_manager as sm_mod
        sm_mod.sandbox_manager.get_container = MagicMock(return_value=None)
        resp = client.get("/sandbox/repo-1/status", headers=TOKEN_HEADER)
        assert resp.status_code == 200
        assert resp.json()["status"] == "not_found"

    def test_status_returns_container_status(self, client: TestClient) -> None:
        import workspaces.sandbox_manager as sm_mod
        mock_container = MagicMock()
        mock_container.status = "running"
        sm_mod.sandbox_manager.get_container = MagicMock(return_value=mock_container)
        resp = client.get("/sandbox/repo-1/status", headers=TOKEN_HEADER)
        assert resp.status_code == 200
        assert resp.json()["status"] == "running"
