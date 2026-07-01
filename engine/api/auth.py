"""
Service-to-service authentication for the Continuum engine.

Every protected route depends on `require_service_token`.  The token is read
once at startup from ENGINE_SERVICE_TOKEN.  Requests that omit or mismatch the
Bearer token receive a 401 before any handler logic runs.
"""

import hmac
import os

from fastapi import Depends, HTTPException, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

_SERVICE_TOKEN: str | None = os.environ.get("ENGINE_SERVICE_TOKEN")
_bearer_scheme = HTTPBearer(auto_error=True)


def _token_configured() -> bool:
    return bool(_SERVICE_TOKEN)


def require_service_token(
    credentials: HTTPAuthorizationCredentials = Security(_bearer_scheme),
) -> None:
    """
    FastAPI dependency — raises 401 when:
    - ENGINE_SERVICE_TOKEN is not set in the environment, OR
    - the request's Bearer token does not match.

    Uses hmac.compare_digest to prevent timing-side-channel leaks.
    """
    if not _SERVICE_TOKEN:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Engine is not configured for authenticated access. "
                "Set ENGINE_SERVICE_TOKEN in the environment."
            ),
        )

    if not hmac.compare_digest(credentials.credentials, _SERVICE_TOKEN):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid service token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
