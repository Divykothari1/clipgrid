"""Stage 3 (TRANSCRIBE): faster-whisper transcription with safe CUDA -> CPU fallback."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


class TranscribeError(RuntimeError):
    """Raised when faster-whisper transcription fails on all available devices."""


def _candidate_targets(device: str, compute_type: str) -> list[tuple[str, str]]:
    req_device = (device or "auto").strip().lower()
    req_compute = (compute_type or "auto").strip().lower()

    if req_device == "cpu":
        return [("cpu", "int8" if req_compute == "auto" else req_compute)]

    if req_device == "cuda":
        ct = "int8_float16" if req_compute == "auto" else req_compute
        return [("cuda", ct)]

    # auto: prefer CUDA (int8_float16 is ideal for RTX 3050 4 GB VRAM), then CPU int8
    cuda_ct = "int8_float16" if req_compute == "auto" else req_compute
    return [("cuda", cuda_ct), ("cpu", "int8")]


def _run_whisper_once(
    audio_path: Path,
    *,
    model_size: str,
    device: str,
    compute_type: str,
    language: str | None = None,
) -> dict[str, Any]:
    from faster_whisper import WhisperModel

    logger.info(
        "Loading faster-whisper model=%s device=%s compute_type=%s",
        model_size,
        device,
        compute_type,
    )
    model = WhisperModel(model_size, device=device, compute_type=compute_type)
    segments_iter, info = model.transcribe(
        str(audio_path),
        word_timestamps=True,
        vad_filter=True,
        language=language if language and language != "auto" else None,
    )

    segments: list[dict[str, Any]] = []
    for seg in segments_iter:
        words: list[dict[str, Any]] = []
        for word in seg.words or []:
            words.append(
                {
                    "start": round(float(word.start), 3),
                    "end": round(float(word.end), 3),
                    "word": word.word,
                    "probability": (
                        round(float(word.probability), 4)
                        if word.probability is not None
                        else None
                    ),
                }
            )
        segments.append(
            {
                "start": round(float(seg.start), 3),
                "end": round(float(seg.end), 3),
                "text": (seg.text or "").strip(),
                "words": words,
            }
        )

    duration = float(info.duration) if getattr(info, "duration", None) else None
    lang_prob = (
        round(float(info.language_probability), 4)
        if getattr(info, "language_probability", None) is not None
        else None
    )
    return {
        "language": getattr(info, "language", None),
        "language_probability": lang_prob,
        "duration": round(duration, 3) if duration is not None else None,
        "model_size": model_size,
        "device_used": device,
        "compute_type_used": compute_type,
        "segments": segments,
    }


def transcribe_audio_file(
    audio_path: str | Path,
    *,
    model_size: str = "small",
    device: str = "auto",
    compute_type: str = "auto",
    language: str | None = None,
) -> dict[str, Any]:
    """Transcribe WAV audio with word timestamps and safe CUDA -> CPU fallback."""
    src = Path(audio_path).resolve()
    if not src.is_file():
        raise TranscribeError(f"Audio file not found for transcription: {src.name}")

    targets = _candidate_targets(device, compute_type)
    last_error: Exception | None = None

    for idx, (target_device, target_compute) in enumerate(targets):
        try:
            return _run_whisper_once(
                src,
                model_size=model_size,
                device=target_device,
                compute_type=target_compute,
                language=language,
            )
        except Exception as exc:
            last_error = exc
            has_fallback = idx < len(targets) - 1
            if has_fallback:
                logger.warning(
                    "faster-whisper failed on %s/%s (%s); falling back to %s/%s.",
                    target_device,
                    target_compute,
                    exc,
                    targets[idx + 1][0],
                    targets[idx + 1][1],
                )
            else:
                logger.error(
                    "faster-whisper failed on final target %s/%s: %s",
                    target_device,
                    target_compute,
                    exc,
                )

    raise TranscribeError(f"Transcription failed: {last_error}") from last_error
