"""Storage adapter abstraction for ClipGrid artifacts.

Keeps media and JSON artifacts behind a narrow interface so local disk storage
in development can be swapped for S3-compatible object storage in production.
"""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Any, BinaryIO, Protocol, runtime_checkable

from .config import get_settings

STREAM_CHUNK_BYTES = 1024 * 1024  # 1 MiB


class StorageError(Exception):
    """Base error for storage operations."""


class PathTraversalError(StorageError):
    """Raised when a storage key attempts to escape the storage root."""


class UploadTooLargeError(StorageError):
    """Raised when a streamed upload exceeds the configured byte limit."""


@runtime_checkable
class StorageProvider(Protocol):
    """Interface implemented by local and future cloud storage providers."""

    def save_stream(
        self,
        key: str,
        stream: BinaryIO,
        *,
        max_bytes: int | None = None,
    ) -> tuple[int, str]:
        """Stream bytes to storage and return ``(bytes_written, sha256_hex)``."""
        ...

    def save_file(self, key: str, source_path: str | Path) -> str:
        """Copy a local file into storage under ``key`` and return ``key``."""
        ...

    def save_json(self, key: str, payload: dict[str, Any] | list[Any]) -> str:
        """Serialize JSON atomically to ``key`` and return ``key``."""
        ...

    def read_json(self, key: str) -> dict[str, Any] | list[Any]:
        """Read and parse JSON stored at ``key``."""
        ...

    def get_local_path(self, key: str) -> Path:
        """Return a local filesystem path usable by ffmpeg/ffprobe/whisper."""
        ...

    def exists(self, key: str) -> bool:
        """Return True if an artifact exists at ``key``."""
        ...

    def delete_prefix(self, prefix: str) -> None:
        """Delete all files and directories under ``prefix``."""
        ...


class LocalStorageProvider:
    """Filesystem storage provider with strict path-traversal protection."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).resolve()
        self.root_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_key(self, key: str) -> Path:
        if not key or "\x00" in key:
            raise PathTraversalError("Storage key must be a non-empty safe path.")

        # Reject absolute paths and Windows drive-letter prefixes up front.
        normalized = key.replace("\\", "/")
        if normalized.startswith("/") or (len(normalized) >= 2 and normalized[1] == ":"):
            raise PathTraversalError(f"Absolute storage keys are forbidden: {key!r}")

        parts = [part for part in normalized.split("/") if part not in ("", ".")]
        if not parts or any(part == ".." for part in parts):
            raise PathTraversalError(f"Unsafe storage key rejected: {key!r}")

        candidate = (self.root_dir.joinpath(*parts)).resolve()
        try:
            candidate.relative_to(self.root_dir)
        except ValueError as exc:
            raise PathTraversalError(f"Storage key escapes root directory: {key!r}") from exc

        if candidate == self.root_dir:
            raise PathTraversalError("Storage key cannot refer to the root directory.")
        return candidate

    def save_stream(
        self,
        key: str,
        stream: BinaryIO,
        *,
        max_bytes: int | None = None,
    ) -> tuple[int, str]:
        target = self._resolve_key(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        temp_target = target.with_name(f".{target.name}.part")

        hasher = hashlib.sha256()
        total = 0
        try:
            with temp_target.open("wb") as out:
                while True:
                    chunk = stream.read(STREAM_CHUNK_BYTES)
                    if not chunk:
                        break
                    total += len(chunk)
                    if max_bytes is not None and total > max_bytes:
                        raise UploadTooLargeError(
                            f"Upload exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB."
                        )
                    hasher.update(chunk)
                    out.write(chunk)
            temp_target.replace(target)
        except Exception:
            temp_target.unlink(missing_ok=True)
            raise

        return total, hasher.hexdigest()

    def save_file(self, key: str, source_path: str | Path) -> str:
        source = Path(source_path).resolve()
        if not source.is_file():
            raise FileNotFoundError(f"Source file not found: {source}")

        target = self._resolve_key(key)
        if source == target:
            return key.replace("\\", "/")

        target.parent.mkdir(parents=True, exist_ok=True)
        temp_target = target.with_name(f".{target.name}.part")
        try:
            shutil.copyfile(source, temp_target)
            temp_target.replace(target)
        except Exception:
            temp_target.unlink(missing_ok=True)
            raise
        return key.replace("\\", "/")

    def save_json(self, key: str, payload: dict[str, Any] | list[Any]) -> str:
        target = self._resolve_key(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        temp_target = target.with_name(f".{target.name}.part")
        encoded = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
        try:
            temp_target.write_bytes(encoded)
            temp_target.replace(target)
        except Exception:
            temp_target.unlink(missing_ok=True)
            raise
        return key.replace("\\", "/")

    def read_json(self, key: str) -> dict[str, Any] | list[Any]:
        target = self._resolve_key(key)
        if not target.is_file():
            raise FileNotFoundError(f"Artifact not found: {key}")
        return json.loads(target.read_text(encoding="utf-8"))

    def get_local_path(self, key: str) -> Path:
        return self._resolve_key(key)

    def exists(self, key: str) -> bool:
        try:
            return self._resolve_key(key).is_file()
        except PathTraversalError:
            return False

    def delete_prefix(self, prefix: str) -> None:
        target = self._resolve_key(prefix)
        if target.is_dir():
            shutil.rmtree(target)
        elif target.is_file():
            target.unlink(missing_ok=True)


def get_storage_provider() -> StorageProvider:
    """Factory returning the configured storage provider."""
    settings = get_settings()
    backend = settings.storage_backend.strip().lower()
    if backend == "local":
        return LocalStorageProvider(settings.storage_local_path)
    if backend == "s3":
        # TODO(cloud-deploy): Implement S3StorageProvider using boto3 with
        # presigned URLs and local temp caching for ffmpeg/whisper stages.
        raise NotImplementedError(
            "S3 storage backend is not implemented yet. Set STORAGE_BACKEND=local."
        )
    raise ValueError(f"Unsupported STORAGE_BACKEND: {settings.storage_backend!r}")
