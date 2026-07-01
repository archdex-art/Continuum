"""
Sandbox manager — Docker-backed per-repository workspace containers.

Each active sandbox is a long-running container with the repository bind-
mounted at /workspace. The container is created lazily on /sandbox/create and
torn down on /sandbox/{repo_id}/stop. If the Docker daemon is unreachable at
import time, `available` is False and every operation degrades gracefully
(the API layer turns that into a 503) instead of crashing the whole engine.
"""
import logging

import docker
from docker.errors import DockerException, NotFound

logger = logging.getLogger(__name__)

SANDBOX_IMAGE = "python:3.11-slim"
CONTAINER_LABEL = "continuum.sandbox"


class SandboxManager:
    def __init__(self) -> None:
        self.active_sandboxes: dict[str, object] = {}
        try:
            self._client = docker.from_env()
            self._client.ping()
            self.available = True
        except DockerException as e:
            logger.warning("Docker is not available: %s", e)
            self._client = None
            self.available = False

    def _container_name(self, repo_id: str) -> str:
        return f"continuum-sandbox-{repo_id}"

    def create_sandbox(self, repo_id: str, repo_path: str) -> bool:
        """Create (or reuse) a running container for the given repository."""
        if not self.available:
            return False

        existing = self.get_container(repo_id)
        if existing is not None:
            self.active_sandboxes[repo_id] = existing
            return True

        try:
            container = self._client.containers.run(
                SANDBOX_IMAGE,
                name=self._container_name(repo_id),
                command="tail -f /dev/null",
                volumes={repo_path: {"bind": "/workspace", "mode": "rw"}},
                working_dir="/workspace",
                detach=True,
                labels={CONTAINER_LABEL: repo_id},
                remove=False,
            )
            self.active_sandboxes[repo_id] = container
            return True
        except DockerException as e:
            logger.error("Failed to create sandbox for %s: %s", repo_id, e)
            return False

    def stop_sandbox(self, repo_id: str) -> None:
        """Stop and remove the sandbox container, if any."""
        if not self.available:
            return
        container = self.get_container(repo_id)
        if container is None:
            return
        try:
            container.stop(timeout=5)
            container.remove(force=True)
        except DockerException as e:
            logger.warning("Failed to stop sandbox for %s: %s", repo_id, e)
        finally:
            self.active_sandboxes.pop(repo_id, None)

    def get_container(self, repo_id: str):
        """Return the running container for repo_id, or None."""
        if not self.available:
            return None
        cached = self.active_sandboxes.get(repo_id)
        if cached is not None:
            try:
                cached.reload()
                return cached
            except (DockerException, NotFound):
                self.active_sandboxes.pop(repo_id, None)
        try:
            container = self._client.containers.get(self._container_name(repo_id))
            self.active_sandboxes[repo_id] = container
            return container
        except NotFound:
            return None
        except DockerException as e:
            logger.warning("Failed to fetch sandbox for %s: %s", repo_id, e)
            return None

    def execute_command(self, repo_id: str, command: str) -> str:
        """Run a one-off command inside the sandbox and return combined output."""
        container = self.get_container(repo_id)
        if container is None:
            return "Error: No active sandbox."
        try:
            result = container.exec_run(["/bin/sh", "-c", command], workdir="/workspace")
            output = result.output.decode("utf-8", errors="replace") if result.output else ""
            return output
        except DockerException as e:
            return f"Error executing command: {e}"


sandbox_manager = SandboxManager()
