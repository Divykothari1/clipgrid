"""Stage 4 (DETECT_OR_SLICE): Sentence-snapped sequential multi-part slicer."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

SENTENCE_END_CHARS = (".", "?", "!")
MIN_SLICE_DURATION = 1.0
MIN_TARGET_SECONDS = 15.0
MAX_TARGET_SECONDS = 180.0
PAUSE_GAP_THRESHOLD_SECONDS = 0.35


@dataclass(frozen=True, slots=True)
class CutCandidate:
    time: float
    priority: int  # higher is better (3=sentence_end, 2=pause_gap, 1=segment_boundary)
    reason: str


def _collect_segments(transcript_data: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not isinstance(transcript_data, dict):
        return []
    raw_segments = transcript_data.get("segments")
    if not isinstance(raw_segments, list):
        return []
    return [seg for seg in raw_segments if isinstance(seg, dict)]


def _collect_cut_candidates(
    segments: list[dict[str, Any]],
    duration_seconds: float,
) -> list[CutCandidate]:
    """Extract ranked boundary candidates from transcript segments and words."""
    candidates: list[CutCandidate] = []
    prev_word_end: float | None = None

    for seg in segments:
        seg_start = seg.get("start")
        seg_end = seg.get("end")
        seg_text = str(seg.get("text") or "").strip()

        if isinstance(seg_start, (int, float)) and 0.0 < float(seg_start) < duration_seconds:
            candidates.append(
                CutCandidate(time=float(seg_start), priority=1, reason="segment_boundary")
            )

        words = seg.get("words")
        if isinstance(words, list) and words:
            for word in words:
                if not isinstance(word, dict):
                    continue
                w_start = word.get("start")
                w_end = word.get("end")
                w_text = str(word.get("word") or "").strip()

                if (
                    prev_word_end is not None
                    and isinstance(w_start, (int, float))
                    and float(w_start) - prev_word_end >= PAUSE_GAP_THRESHOLD_SECONDS
                ):
                    gap_mid = (prev_word_end + float(w_start)) / 2.0
                    if 0.0 < gap_mid < duration_seconds:
                        candidates.append(
                            CutCandidate(time=gap_mid, priority=2, reason="pause_gap")
                        )

                if isinstance(w_end, (int, float)) and 0.0 < float(w_end) < duration_seconds:
                    w_end_f = float(w_end)
                    if w_text.endswith(SENTENCE_END_CHARS):
                        candidates.append(
                            CutCandidate(time=w_end_f, priority=3, reason="sentence_end")
                        )
                    prev_word_end = w_end_f
        elif isinstance(seg_end, (int, float)) and 0.0 < float(seg_end) < duration_seconds:
            prev_word_end = float(seg_end)

        if isinstance(seg_end, (int, float)) and 0.0 < float(seg_end) < duration_seconds:
            seg_end_f = float(seg_end)
            if seg_text.endswith(SENTENCE_END_CHARS):
                candidates.append(
                    CutCandidate(time=seg_end_f, priority=3, reason="sentence_end")
                )
            else:
                candidates.append(
                    CutCandidate(time=seg_end_f, priority=1, reason="segment_boundary")
                )

    return candidates


def _pick_cut_point(
    target_time: float,
    min_cut: float,
    max_cut: float,
    candidates: list[CutCandidate],
    snap_window_seconds: float,
) -> tuple[float, str]:
    low = max(min_cut, target_time - snap_window_seconds)
    high = min(max_cut, target_time + snap_window_seconds)

    best: CutCandidate | None = None
    best_score: tuple[int, float] | None = None

    for cand in candidates:
        if low <= cand.time <= high:
            # Prefer higher priority (sentence end > pause gap > segment boundary),
            # then closest distance to target_time.
            score = (cand.priority, -abs(cand.time - target_time))
            if best_score is None or score > best_score:
                best_score = score
                best = cand

    if best is not None:
        return round(best.time, 3), best.reason
    return round(target_time, 3), "target"


def _build_excerpt(
    segments: list[dict[str, Any]],
    start_seconds: float,
    end_seconds: float,
    max_chars: int = 240,
) -> str | None:
    parts: list[str] = []
    for seg in segments:
        seg_start = seg.get("start")
        seg_end = seg.get("end")
        if not isinstance(seg_start, (int, float)) or not isinstance(seg_end, (int, float)):
            continue
        if float(seg_end) <= start_seconds or float(seg_start) >= end_seconds:
            continue
        text = str(seg.get("text") or "").strip()
        if text:
            parts.append(text)
    if not parts:
        return None
    joined = " ".join(parts)
    if len(joined) > max_chars:
        return joined[: max_chars - 3].rstrip() + "..."
    return joined


def _build_title(part_number: int, total_parts: int, excerpt: str | None) -> str:
    prefix = f"Part {part_number}/{total_parts}"
    if not excerpt:
        return prefix
    words = excerpt.split()[:8]
    snippet = " ".join(words).rstrip(".,;:-")
    if not snippet:
        return prefix
    full = f"{prefix} — {snippet}"
    if len(full) > 120:
        return full[:117].rstrip() + "..."
    return full


def _next_word_or_segment_start(
    segments: list[dict[str, Any]],
    after_time: float,
    total_duration: float,
) -> float:
    """Find the earliest word/segment start strictly after ``after_time``."""
    earliest = total_duration
    for seg in segments:
        words = seg.get("words")
        if isinstance(words, list) and words:
            for word in words:
                if not isinstance(word, dict):
                    continue
                ws = word.get("start")
                if isinstance(ws, (int, float)) and float(ws) > after_time + 0.01:
                    earliest = min(earliest, float(ws))
        else:
            ss = seg.get("start")
            if isinstance(ss, (int, float)) and float(ss) > after_time + 0.01:
                earliest = min(earliest, float(ss))
    return earliest


def _apply_breathing_tail(
    cut_time: float,
    reason: str,
    segments: list[dict[str, Any]],
    total_duration: float,
    max_pad_seconds: float = 0.25,
) -> float:
    """Add a gentle breathing tail inside silence after a sentence/pause cut."""
    if max_pad_seconds <= 0 or reason not in ("sentence_end", "pause_gap"):
        return round(cut_time, 3)
    next_start = _next_word_or_segment_start(segments, cut_time, total_duration)
    gap = next_start - cut_time
    if gap <= 0.12:
        return round(cut_time, 3)
    # Place the continuous boundary slightly past the final syllable while leaving
    # clean silence before the next clip's first word.
    pad = min(max_pad_seconds, gap * 0.5)
    return round(min(total_duration, cut_time + pad), 3)


def plan_sequential_slices(
    duration_seconds: float,
    transcript_data: dict[str, Any] | None = None,
    target_seconds: float = 45.0,
    *,
    min_tail_seconds: float = 12.0,
    snap_window_seconds: float = 10.0,
    tail_pad_seconds: float = 0.25,
) -> list[dict[str, Any]]:
    """Split a video sequentially into sentence-snapped multi-part clips.

    Returns a list of ordered slice plan dicts containing ``part_number``,
    ``total_parts``, ``title``, ``start_seconds``, ``end_seconds``,
    ``duration_seconds``, ``transcript_excerpt``, and ``cut_reason``.
    """
    if not math.isfinite(duration_seconds) or duration_seconds <= 0:
        raise ValueError("duration_seconds must be a positive finite number.")

    target = float(target_seconds)
    if target < MIN_TARGET_SECONDS or target > MAX_TARGET_SECONDS:
        raise ValueError(
            f"target_seconds must be between {int(MIN_TARGET_SECONDS)} and {int(MAX_TARGET_SECONDS)}."
        )

    total_duration = round(float(duration_seconds), 3)
    segments = _collect_segments(transcript_data)

    # Very short video: always emit a single clip spanning the whole video.
    if total_duration <= target + min_tail_seconds:
        excerpt = _build_excerpt(segments, 0.0, total_duration)
        return [
            {
                "part_number": 1,
                "total_parts": 1,
                "title": _build_title(1, 1, excerpt),
                "start_seconds": 0.0,
                "end_seconds": total_duration,
                "duration_seconds": total_duration,
                "transcript_excerpt": excerpt,
                "cut_reason": "eof",
            }
        ]

    candidates = _collect_cut_candidates(segments, total_duration)
    raw_ranges: list[tuple[float, float, str]] = []
    cursor = 0.0

    while cursor < total_duration - 0.05:
        remaining = total_duration - cursor
        if remaining <= target + min_tail_seconds:
            raw_ranges.append((round(cursor, 3), total_duration, "eof"))
            break

        ideal_cut = cursor + target
        min_cut = cursor + max(MIN_SLICE_DURATION, target * 0.45)
        max_cut = total_duration - MIN_SLICE_DURATION
        if min_cut >= max_cut:
            raw_ranges.append((round(cursor, 3), total_duration, "eof"))
            break

        cut_time, reason = _pick_cut_point(
            ideal_cut,
            min_cut,
            max_cut,
            candidates,
            snap_window_seconds,
        )
        padded_cut = _apply_breathing_tail(
            cut_time,
            reason,
            segments,
            total_duration,
            max_pad_seconds=tail_pad_seconds,
        )
        raw_ranges.append((round(cursor, 3), padded_cut, reason))
        cursor = padded_cut

    # Defensive tail merge if snapping left a tiny final sliver.
    if len(raw_ranges) >= 2:
        last_start, last_end, last_reason = raw_ranges[-1]
        if (last_end - last_start) < min_tail_seconds:
            prev_start, _, _ = raw_ranges[-2]
            raw_ranges[-2] = (prev_start, last_end, last_reason)
            raw_ranges.pop()

    total_parts = len(raw_ranges)
    planned: list[dict[str, Any]] = []
    for idx, (start_s, end_s, reason) in enumerate(raw_ranges, start=1):
        dur_s = round(max(0.0, end_s - start_s), 3)
        excerpt = _build_excerpt(segments, start_s, end_s)
        planned.append(
            {
                "part_number": idx,
                "total_parts": total_parts,
                "title": _build_title(idx, total_parts, excerpt),
                "start_seconds": start_s,
                "end_seconds": end_s,
                "duration_seconds": dur_s,
                "transcript_excerpt": excerpt,
                "cut_reason": reason,
            }
        )

    return planned
