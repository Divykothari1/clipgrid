"""Stage 2 (EXTRACT_AUDIO): FFmpeg mono 16 kHz PCM WAV extraction."""

from __future__ import annotations

import subprocess
from pathlib import Path


class AudioExtractError(RuntimeError):
    """Raised when FFmpeg audio extraction fails."""


def extract_audio_wav(input_path: str | Path, output_path: str | Path) -> Path:
    """Extract normalized mono 16 kHz PCM WAV using subprocess arg list (no shell=True)."""
    src = Path(input_path).resolve()
    if not src.is_file():
        raise AudioExtractError(f"Source video file not found: {src.name}")

    dest = Path(output_path).resolve()
    dest.parent.mkdir(parents=True, exist_ok=True)
    temp_dest = dest.with_name(f".{dest.name}.part.wav")

    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(src),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        str(temp_dest),
    ]
    try:
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=900,
            check=False,
        )
    except FileNotFoundError as exc:
        temp_dest.unlink(missing_ok=True)
        raise AudioExtractError(
            "ffmpeg is not installed or not on PATH. Install FFmpeg to extract audio."
        ) from exc
    except subprocess.TimeoutExpired as exc:
        temp_dest.unlink(missing_ok=True)
        raise AudioExtractError("Audio extraction timed out after 15 minutes.") from exc

    if result.returncode != 0 or not temp_dest.is_file() or temp_dest.stat().st_size == 0:
        temp_dest.unlink(missing_ok=True)
        tail = (result.stderr or "").strip().splitlines()[-3:]
        detail = " ".join(tail) if tail else "Unknown FFmpeg error."
        raise AudioExtractError(f"FFmpeg audio extraction failed: {detail}")

    temp_dest.replace(dest)
    return dest
