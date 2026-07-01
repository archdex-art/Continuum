"""
Tests for engine/api/routers/repositories.py

All external dependencies are patched via conftest.py stubs and per-fixture
patches so the tests run without Qdrant, Postgres, or Docker.
"""
import importlib
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

TOKEN_HEADER = {"Authorization": "Bearer test-token"}


# ---------------------------------------------------------------------------
# App fixture
# ---------------------------------------------------------------------------

@pytest.fixture()
def client() -> TestClient:
    """TestClient with the repositories router mounted under /repositories."""
    with (
        patch("workers.scanner.scanner_worker") as mock_scanner,
        patch("services.ingestion_service.ingestion_service") as mock_ingest,
    ):
        mock_scanner.process_repository = MagicMock()
        mock_scanner._run_agents = MagicMock()
        mock_ingest.is_materialized = MagicMock(return_value=True)
        mock_ingest.traverse_repository = MagicMock(return_value=[])
        mock_ingest.delete_repository = MagicMock()

        # Reload api.auth so _SERVICE_TOKEN picks up the env var set in conftest.
        import api.auth as auth_mod
        importlib.reload(auth_mod)

        # Import the router after all patches are in place.
        from api.routers import repositories  # noqa: PLC0415
        importlib.reload(repositories)

        app = FastAPI()
        app.include_router(repositories.router, prefix="/repositories")
        yield TestClient(app, raise_server_exceptions=False)


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

class TestRepositoriesScan:
    def test_scan_returns_200_with_valid_payload(self, client: TestClient) -> None:
        payload = {"githubUrl": "https://github.com/alice/repo", "repoId": "repo-1", "workspaceId": "ws-1"}
        resp = client.post("/repositories/scan", json=payload, headers=TOKEN_HEADER)
        assert resp.status_code == 200
        body = resp.json()
        assert body["repoId"] == "repo-1"
        assert body["status"] == "pending"

    def test_scan_missing_token_returns_403(self, client: TestClient) -> None:
        payload = {"githubUrl": "https://github.com/alice/repo", "repoId": "repo-1"}
        resp = client.post("/repositories/scan", json=payload)
        assert resp.status_code == 403

    def test_scan_wrong_token_returns_401(self, client: TestClient) -> None:
        payload = {"githubUrl": "https://github.com/alice/repo", "repoId": "repo-1"}
        resp = client.post(
            "/repositories/scan",
            json=payload,
            headers={"Authorization": "Bearer bad-token"},
        )
        assert resp.status_code == 401


class TestRepositoriesDelete:
    def test_delete_returns_200(self, client: TestClient) -> None:
        resp = client.delete("/repositories/repo-abc", headers=TOKEN_HEADER)
        assert resp.status_code == 200
        assert resp.json()["status"] == "deleted"

    def test_delete_missing_token_returns_403(self, client: TestClient) -> None:
        resp = client.delete("/repositories/repo-abc")
        assert resp.status_code == 403


class TestRepositoriesReanalyze:
    def test_reanalyze_enqueues_agents(self, client: TestClient) -> None:
        with patch(
            "services.database_service.database_service.update_repository_status",
            new_callable=AsyncMock,
        ):
            resp = client.post("/repositories/repo-xyz/reanalyze", headers=TOKEN_HEADER)
        assert resp.status_code == 200
        assert resp.json()["status"] == "running"


class TestRepositoriesList:
    def test_list_returns_repositories(self, client: TestClient) -> None:
        with patch(
            "services.database_service.database_service.list_repositories",
            new_callable=AsyncMock,
            return_value=[
                {
                    "id": "repo-1",
                    "name": "my-app",
                    "fullName": "alice/my-app",
                    "url": "https://github.com/alice/my-app",
                    "status": "completed",
                }
            ],
        ):
            resp = client.get("/repositories/", headers=TOKEN_HEADER)
        assert resp.status_code == 200
        body = resp.json()
        assert body["repositories"][0]["id"] == "repo-1"
        assert body["repositories"][0]["fullName"] == "alice/my-app"

    def test_list_missing_token_returns_403(self, client: TestClient) -> None:
        resp = client.get("/repositories/")
        assert resp.status_code == 403

    def test_list_returns_empty_array_when_no_repositories(self, client: TestClient) -> None:
        with patch(
            "services.database_service.database_service.list_repositories",
            new_callable=AsyncMock,
            return_value=[],
        ):
            resp = client.get("/repositories/", headers=TOKEN_HEADER)
        assert resp.status_code == 200
        assert resp.json()["repositories"] == []
