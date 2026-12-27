"""Stage 1 (DOWNLOAD): ffprobe metadata inspection and YouTube ingestion via yt-dlp."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any


class IngestError(RuntimeError):
    """Raised when video download or metadata probing fails."""


def probe_duration_seconds(file_path: str | Path) -> float | None:
    """Inspect video duration using ffprobe subprocess arg list (no shell=True)."""
    target = Path(file_path)
    if not target.is_file():
        return None

    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(target),
    ]
    try:
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
    except FileNotFoundError as exc:
        raise IngestError(
            "ffprobe is not installed or not on PATH. Install FFmpeg to process videos."
        ) from exc
    except subprocess.TimeoutExpired:
        return None

    if result.returncode != 0:
        return None

    raw = result.stdout.strip()
    if not raw or raw.upper() == "N/A":
        return None
    try:
        duration = float(raw)
        return duration if duration > 0 else None
    except ValueError:
        return None


def _friendly_ytdlp_error(raw_error: str) -> str:
    lower = raw_error.lower()
    if any(
        needle in lower
        for needle in (
            "sign in to confirm",
            "not a bot",
            "bot",
            "http error 403",
            "403: forbidden",
            "age-restricted",
            "login required",
            "confirm your age",
        )
    ):
        return (
            "YouTube blocked automated download (bot-check, sign-in, or HTTP 403). "
            "Use Direct MP4 Upload instead, or configure optional YTDLP_COOKIES_FILE "
            "in backend/.env."
        )
    if "video unavailable" in lower or "private video" in lower:
        return "This YouTube video is unavailable or private. Try a public video or Direct Upload."
    return f"YouTube download failed: {raw_error}"


def download_youtube_video(
    url: str,
    output_path: str | Path,
    *,
    cookies_file: str | None = None,
) -> tuple[Path, str | None, float | None]:
    """Download a YouTube video as MP4 via yt-dlp.

    Returns ``(output_path, video_title, duration_seconds)``.
    """
    import yt_dlp

    dest = Path(output_path).resolve()
    dest.parent.mkdir(parents=True, exist_ok=True)
    outtmpl = str(dest.with_suffix(".%(ext)s"))

    ydl_opts: dict[str, Any] = {
        "outtmpl": outtmpl,
        "format": "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        "merge_output_format": "mp4",
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "retries": 2,
        "fragment_retries": 2,
    }

    if cookies_file:
        cookie_path = Path(cookies_file).expanduser()
        if cookie_path.is_file():
            ydl_opts["cookiefile"] = str(cookie_path)

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)
    except Exception as exc:
        raise IngestError(_friendly_ytdlp_error(str(exc))) from exc

    if not dest.is_file():
        # Handle fallback if yt-dlp merged into a different container extension.
        matches = sorted(
            p for p in dest.parent.glob(f"{dest.stem}.*") if p.is_file() and p.suffix != ".part"
        )
        if not matches:
            raise IngestError("YouTube download completed but output video file was not found.")
        actual = matches[0]
        if actual != dest:
            actual.replace(dest)

    title = info.get("title") if isinstance(info, dict) else None
    duration = info.get("duration") if isinstance(info, dict) else None
    probed_duration = probe_duration_seconds(dest)
    final_duration = probed_duration if probed_duration is not None else (
        float(duration) if isinstance(duration, (int, float)) and duration > 0 else None
    )
    return dest, (str(title).strip() if title else None), final_duration
