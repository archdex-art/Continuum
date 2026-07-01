import os
# pyrefly: ignore [missing-import]
import uvicorn
# pyrefly: ignore [missing-import]
from fastapi import FastAPI
# pyrefly: ignore [missing-import]
from fastapi.middleware.cors import CORSMiddleware
from core.config import settings
from api.routers import repositories, chat, agents
from api import sandbox, websockets
from services.database_service import database_service
from services.cache_service import cache_service
from metrics import metrics

app = FastAPI(
    title=settings.app_name,
    description="Continuum Repository Intelligence Service",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    # Restrict allowed origins. Set CORS_ALLOWED_ORIGINS in the environment as a
    # comma-separated list, e.g. "http://localhost:3000,https://app.example.com".
    # Falls back to localhost:3000 only — never a wildcard in any environment.
    allow_origins=[
        o.strip()
        for o in os.environ.get("CORS_ALLOWED_ORIGINS", "http://localhost:3000").split(",")
        if o.strip()
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.on_event("startup")
async def startup_event():
    await database_service.connect()
    cache_service.connect(settings.redis_url, ttl=settings.cache_ttl_seconds)


@app.on_event("shutdown")
async def shutdown_event():
    await database_service.close()


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "cache_enabled": cache_service.enabled,
    }


@app.get("/metrics")
def get_metrics():
    """Operational metrics: latency, token estimates, cache hit rate."""
    return metrics.summary()


app.include_router(repositories.router, prefix="/repositories", tags=["Repositories"])
app.include_router(chat.router, tags=["Chat"])
app.include_router(agents.router, tags=["Agents"])
app.include_router(sandbox.router, prefix="/sandbox", tags=["Sandbox"])
app.include_router(websockets.router, prefix="/ws/sandbox", tags=["WebSockets"])

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=settings.debug)
