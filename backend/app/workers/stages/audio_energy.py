"""Pure wave + numpy audio energy peak analyzer for AI highlight scoring.

Reuses the PyAV-bypass PCM16 16 kHz mono WAV loader so it stays fast,
dependency-free, and immune to PyAV breaking changes.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np

from .transcribe import load_pcm16_wav_as_float32


def analyze_audio_energy_samples(
    samples: np.ndarray,
    *,
    sample_rate: int = 16_000,
    window_seconds: float = 1.0,
    step_seconds: float = 0.5,
    peak_zscore_threshold: float = 1.25,
    merge_gap_seconds: float = 2.0,
    max_peaks: int = 20,
) -> dict[str, Any]:
    """Compute RMS energy curve, robust z-scores, and top hype/reaction peak windows."""
    if not isinstance(samples, np.ndarray) or samples.ndim != 1 or samples.size == 0:
        return {
            "duration_seconds": 0.0,
            "window_seconds": window_seconds,
            "step_seconds": step_seconds,
            "median_rms": 0.0,
            "max_rms": 0.0,
            "peaks": [],
            "curve_sample": [],
        }

    duration = float(samples.size) / float(sample_rate)
    win_size = max(1, int(round(window_seconds * sample_rate)))
    step_size = max(1, int(round(step_seconds * sample_rate)))

    starts: list[float] = []
    rms_values: list[float] = []

    if samples.size <= win_size:
        rms = float(np.sqrt(np.mean(np.square(samples, dtype=np.float64))))
        starts.append(0.0)
        rms_values.append(rms)
    else:
        for offset in range(0, samples.size - win_size + 1, step_size):
            chunk = samples[offset : offset + win_size]
            rms = float(np.sqrt(np.mean(np.square(chunk, dtype=np.float64))))
            starts.append(offset / float(sample_rate))
            rms_values.append(rms)

    arr = np.asarray(rms_values, dtype=np.float64)
    median_rms = float(np.median(arr))
    max_rms = float(np.max(arr))
    mad = float(np.median(np.abs(arr - median_rms)))
    # Consistent estimator for normal sigma from MAD; fall back to std if flat/sparse.
    robust_sigma = 1.4826 * mad
    if robust_sigma < 1e-6:
        robust_sigma = float(np.std(arr))

    if robust_sigma < 1e-6:
        z_scores = np.zeros_like(arr)
    else:
        z_scores = (arr - median_rms) / robust_sigma

    if max_rms > 1e-8:
        norm_curve = arr / max_rms
    else:
        norm_curve = np.zeros_like(arr)

    # Identify active peak windows above threshold and merge nearby bursts.
    raw_windows: list[tuple[float, float, float, float]] = []
    for idx, z in enumerate(z_scores):
        if z >= peak_zscore_threshold:
            w_start = starts[idx]
            w_end = min(duration, w_start + window_seconds)
            raw_windows.append((w_start, w_end, float(z), float(norm_curve[idx])))

    merged: list[dict[str, float]] = []
    for w_start, w_end, z_val, norm_val in raw_windows:
        if merged and w_start <= merged[-1]["end"] + merge_gap_seconds:
            merged[-1]["end"] = round(max(merged[-1]["end"], w_end), 3)
            merged[-1]["max_zscore"] = round(max(merged[-1]["max_zscore"], z_val), 3)
            merged[-1]["peak_score"] = round(max(merged[-1]["peak_score"], norm_val), 3)
        else:
            merged.append(
                {
                    "start": round(w_start, 3),
                    "end": round(w_end, 3),
                    "max_zscore": round(z_val, 3),
                    "peak_score": round(norm_val, 3),
                }
            )

    # Rank peaks by combined z-score / normalized energy and keep top N.
    ranked = sorted(
        merged,
        key=lambda p: (p["max_zscore"], p["peak_score"]),
        reverse=True,
    )[:max_peaks]
    # Re-order chronologically for compact prompt readability.
    ranked_chrono = sorted(ranked, key=lambda p: p["start"])

    # Downsample normalized curve to <= 120 points for lightweight JSON storage.
    stride = max(1, len(norm_curve) // 120)
    curve_sample = [
        {"t": round(starts[i], 2), "e": round(float(norm_curve[i]), 3)}
        for i in range(0, len(norm_curve), stride)
    ]

    return {
        "duration_seconds": round(duration, 3),
        "window_seconds": window_seconds,
        "step_seconds": step_seconds,
        "median_rms": round(median_rms, 6),
        "max_rms": round(max_rms, 6),
        "peak_count": len(ranked_chrono),
        "peaks": ranked_chrono,
        "curve_sample": curve_sample,
    }


def analyze_audio_energy_wav(
    wav_path: str | Path,
    *,
    window_seconds: float = 1.0,
    step_seconds: float = 0.5,
    peak_zscore_threshold: float = 1.25,
    merge_gap_seconds: float = 2.0,
    max_peaks: int = 20,
) -> dict[str, Any]:
    """Load mono 16 kHz PCM WAV via stdlib wave + numpy and detect energy peaks."""
    samples = load_pcm16_wav_as_float32(Path(wav_path).resolve())
    return analyze_audio_energy_samples(
        samples,
        sample_rate=16_000,
        window_seconds=window_seconds,
        step_seconds=step_seconds,
        peak_zscore_threshold=peak_zscore_threshold,
        merge_gap_seconds=merge_gap_seconds,
        max_peaks=max_peaks,
    )
