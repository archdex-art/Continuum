"""
Shared test configuration — stubs that must be installed BEFORE any engine
module is imported.  conftest.py at the tests/ level is the earliest hook
pytest provides.
"""
import os
import sys
import types
from unittest.mock import MagicMock

# ---------------------------------------------------------------------------
# 0. Environment variables required by modules that validate at import time.
# ---------------------------------------------------------------------------
os.environ.setdefault("ENGINE_SERVICE_TOKEN", "test-token")
os.environ.setdefault("GEMINI_API_KEY", "fake-key")
os.environ.setdefault("QDRANT_URL", "localhost")

# ---------------------------------------------------------------------------
# 1. Stub 'workspaces.sandbox_manager' — module does not yet exist in the repo.
# ---------------------------------------------------------------------------

_workspaces_pkg = types.ModuleType("workspaces")
_sandbox_mgr_mod = types.ModuleType("workspaces.sandbox_manager")
_sandbox_mgr_stub = MagicMock()
_sandbox_mgr_stub.available = True
_sandbox_mgr_mod.sandbox_manager = _sandbox_mgr_stub  # type: ignore[attr-defined]
_workspaces_pkg.sandbox_manager = _sandbox_mgr_mod  # type: ignore[attr-defined]
sys.modules.setdefault("workspaces", _workspaces_pkg)
sys.modules.setdefault("workspaces.sandbox_manager", _sandbox_mgr_mod)

# ---------------------------------------------------------------------------
# 2. Stub 'services.qdrant_service' so QdrantService.__init__ never dials
#    the network.  Replacing the entire module means scanner.py also gets
#    the stub singleton when it does `from services.qdrant_service import ...`
# ---------------------------------------------------------------------------

_qdrant_svc_stub = MagicMock()
_qdrant_svc_mod = types.ModuleType("services.qdrant_service")
_qdrant_svc_mod.qdrant_service = _qdrant_svc_stub  # type: ignore[attr-defined]
_qdrant_svc_mod.QdrantService = MagicMock(return_value=_qdrant_svc_stub)  # type: ignore[attr-defined]
sys.modules.setdefault("services.qdrant_service", _qdrant_svc_mod)

# ---------------------------------------------------------------------------
# 3. Stub sentence-transformers (heavy ML dep; not installed in CI/local test).
# ---------------------------------------------------------------------------

if "sentence_transformers" not in sys.modules:
    _st_mod = types.ModuleType("sentence_transformers")
    _st_mod.SentenceTransformer = MagicMock()  # type: ignore[attr-defined]
    sys.modules["sentence_transformers"] = _st_mod
