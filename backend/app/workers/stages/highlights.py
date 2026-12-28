"""AI Highlight scoring (OpenRouter LLM + deterministic heuristic fallback) & auto template."""

from __future__ import annotations

import logging
import math
from typing import Any

from app.core.llm import LLMError, OpenRouterClient

from .slicer import _build_excerpt, _collect_cut_candidates, _collect_segments, _pick_cut_point

logger = logging.getLogger(__name__)

GAMING_KEYWORDS: tuple[str, ...] = (
    "gameplay",
    "gaming",
    "valorant",
    "minecraft",
    "gta",
    "bgmi",
    "pubg",
    "fortnite",
    "cs2",
    "csgo",
    "clutch",
    "ace",
    "headshot",
    "lobby",
    "facecam",
    "stream",
    "carryminati",
    "kai cenat",
    "elden ring",
    "roblox",
    "warzone",
    "fifa",
    "cod",
)

CINEMA_KEYWORDS: tuple[str, ...] = (
    "podcast",
    "interview",
    "standup",
    "stand-up",
    "comedy",
    "tutorial",
    "dsa",
    "roadmap",
    "explained",
    "lecture",
    "movie",
    "review",
    "documentary",
    "news",
    "course",
    "coding",
    "programming",
)

EXCITEMENT_KEYWORDS: tuple[str, ...] = (
    "insane",
    "crazy",
    "unbelievable",
    "secret",
    "mistake",
    "fastest",
    "never",
    "always",
    "clutch",
    "omg",
    "bhai",
    "yaar",
    "khatarnak",
    "epic",
    "viral",
    "shocking",
    "truth",
    "hack",
    "tip",
    "important",
    "wait",
    "listen",
)


def _clamp_score(value: Any, default: float = 50.0) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(parsed):
        return default
    return round(max(0.0, min(100.0, parsed)), 1)


def _overlap_ratio(a_start: float, a_end: float, b_start: float, b_end: float) -> float:
    inter = max(0.0, min(a_end, b_end) - max(a_start, b_start))
    if inter <= 0.0:
        return 0.0
    shorter = min(max(0.001, a_end - a_start), max(0.001, b_end - b_start))
    return inter / shorter


def resolve_auto_template(
    *,
    title: str,
    transcript_data: dict[str, Any] | None,
    llm_suggestion: str | None = None,
    llm_reason: str | None = None,
) -> tuple[str, str]:
    """Resolve ``auto`` template using LLM suggestion first, then keyword cues."""
    if llm_suggestion in ("gaming_split", "cinema_center"):
        reason = (llm_reason or "").strip() or f"Selected {llm_suggestion} from content analysis."
        return llm_suggestion, reason

    segments = _collect_segments(transcript_data)
    sample_text = " ".join(
        [title or "", *[str(seg.get("text") or "") for seg in segments[:20]]]
    ).lower()

    gaming_hits = [kw for kw in GAMING_KEYWORDS if kw in sample_text]
    cinema_hits = [kw for kw in CINEMA_KEYWORDS if kw in sample_text]

    if gaming_hits and len(gaming_hits) > len(cinema_hits):
        matched = ", ".join(gaming_hits[:3])
        return (
            "gaming_split",
            f"Detected gaming/stream cues ({matched}); best suited for 30/40/30 facecam split.",
        )

    if cinema_hits:
        matched = ", ".join(cinema_hits[:3])
        return (
            "cinema_center",
            f"Detected talking-head/podcast/educational cues ({matched}); using centered 16:9 layout.",
        )

    return (
        "cinema_center",
        "No strong gaming/facecam cues detected; defaulting to cinema_center for clean framing.",
    )


def validate_and_refine_highlights(
    raw_highlights: list[dict[str, Any]],
    *,
    duration_seconds: float,
    transcript_data: dict[str, Any] | None,
    min_clip_seconds: float = 20.0,
    max_clip_seconds: float = 60.0,
    max_clips: int = 6,
    snap_window_seconds: float = 4.0,
    default_template: str = "cinema_center",
    max_overlap_ratio: float = 0.35,
) -> list[dict[str, Any]]:
    """Clamp, sentence-snap, duration-enforce, deduplicate, and rank highlight candidates."""
    if not math.isfinite(duration_seconds) or duration_seconds <= 0:
        return []

    total_dur = round(float(duration_seconds), 3)
    eff_min = min(float(min_clip_seconds), total_dur)
    eff_max = min(max(eff_min, float(max_clip_seconds)), total_dur)
    segments = _collect_segments(transcript_data)
    candidates = _collect_cut_candidates(segments, total_dur)

    refined: list[dict[str, Any]] = []
    for raw in raw_highlights:
        if not isinstance(raw, dict):
            continue
        raw_start = raw.get("start_seconds")
        raw_end = raw.get("end_seconds")
        if not isinstance(raw_start, (int, float)) or not isinstance(raw_end, (int, float)):
            continue

        start = max(0.0, min(total_dur, float(raw_start)))
        end = max(0.0, min(total_dur, float(raw_end)))
        if end <= start:
            continue

        # Snap boundaries cleanly toward nearby sentence ends / pause gaps.
        if candidates and start > 0.5:
            snapped_start, _ = _pick_cut_point(
                start,
                max(0.0, start - snap_window_seconds),
                min(end - 1.0, start + snap_window_seconds),
                candidates,
                snap_window_seconds,
            )
            start = snapped_start

        if candidates and end < total_dur - 0.5:
            snapped_end, _ = _pick_cut_point(
                end,
                max(start + 1.0, end - snap_window_seconds),
                min(total_dur, end + snap_window_seconds),
                candidates,
                snap_window_seconds,
            )
            end = snapped_end

        # Enforce [eff_min, eff_max] bounds.
        span = end - start
        if span < eff_min:
            needed = eff_min - span
            end = min(total_dur, end + needed)
            if end - start < eff_min:
                start = max(0.0, end - eff_min)
        elif span > eff_max:
            end = min(total_dur, start + eff_max)

        start = round(max(0.0, start), 3)
        end = round(min(total_dur, end), 3)
        if end <= start + 0.5:
            continue

        score = _clamp_score(raw.get("highlight_score", raw.get("score", 50.0)))
        tpl = raw.get("suggested_template")
        if tpl not in ("gaming_split", "cinema_center"):
            tpl = default_template

        excerpt = _build_excerpt(segments, start, end)
        title = str(raw.get("title") or "").strip()
        if not title:
            title = (excerpt.split(".")[0][:60].strip() if excerpt else "") or "Highlight Clip"
        hook_text = str(raw.get("hook_text") or "").strip() or None
        reason = str(raw.get("reason") or raw.get("highlight_reason") or "").strip() or None

        refined.append(
            {
                "start_seconds": start,
                "end_seconds": end,
                "duration_seconds": round(end - start, 3),
                "title": title[:180],
                "hook_text": hook_text[:280] if hook_text else None,
                "highlight_reason": reason[:320] if reason else None,
                "highlight_score": score,
                "suggested_template": tpl,
                "transcript_excerpt": excerpt,
            }
        )

    # Sort DESC by highlight_score and greedily remove overlapping lower-scoring moments.
    refined.sort(key=lambda item: (-item["highlight_score"], item["start_seconds"]))
    kept: list[dict[str, Any]] = []
    for cand in refined:
        if any(
            _overlap_ratio(
                cand["start_seconds"],
                cand["end_seconds"],
                prev["start_seconds"],
                prev["end_seconds"],
            )
            > max_overlap_ratio
            for prev in kept
        ):
            continue
        kept.append(cand)
        if len(kept) >= max_clips:
            break

    total_parts = len(kept)
    for idx, item in enumerate(kept, start=1):
        item["part_number"] = idx
        item["total_parts"] = total_parts
        if not item["title"].lower().startswith("part "):
            item["title"] = f"Highlight {idx}/{total_parts} — {item['title']}"[:180]

    return kept


def plan_heuristic_highlights(
    *,
    title: str,
    duration_seconds: float,
    transcript_data: dict[str, Any] | None,
    audio_energy: dict[str, Any] | None = None,
    min_clip_seconds: int = 20,
    max_clip_seconds: int = 60,
    max_clips: int = 6,
    fallback_note: str | None = None,
) -> dict[str, Any]:
    """Deterministic offline highlight scorer using audio peaks + speech cues."""
    total_dur = max(0.5, float(duration_seconds))
    segments = _collect_segments(transcript_data)
    peaks = (audio_energy or {}).get("peaks") or []

    target_win = min(total_dur, max(float(min_clip_seconds), min(float(max_clip_seconds), 40.0)))
    step = max(8.0, target_win * 0.45)

    windows: list[dict[str, Any]] = []
    if total_dur <= target_win:
        candidate_starts = [0.0]
    else:
        candidate_starts = []
        cursor = 0.0
        while cursor + float(min_clip_seconds) <= total_dur:
            candidate_starts.append(cursor)
            cursor += step
            if cursor >= total_dur - 1.0:
                break

    for w_start in candidate_starts:
        w_end = min(total_dur, w_start + target_win)
        excerpt = _build_excerpt(segments, w_start, w_end, max_chars=400) or ""
        lower_text = excerpt.lower()
        words_count = len(excerpt.split())
        duration_win = max(1.0, w_end - w_start)

        # 1. Audio energy peak contribution (0..40)
        energy_bonus = 0.0
        for p in peaks:
            if not isinstance(p, dict):
                continue
            ps = float(p.get("start", 0.0))
            pe = float(p.get("end", ps))
            if pe >= w_start and ps <= w_end:
                z = max(0.0, float(p.get("max_zscore", 0.0)))
                energy_bonus = max(energy_bonus, min(40.0, z * 14.0))

        # 2. Speech density contribution (0..25) — ideal ~2.2-3.2 words/sec
        wps = words_count / duration_win
        density_bonus = min(25.0, wps * 9.0)

        # 3. Hook punctuation & excitement keyword cues (0..25)
        punct_bonus = min(12.0, (excerpt.count("?") + excerpt.count("!")) * 4.0)
        kw_hits = [kw for kw in EXCITEMENT_KEYWORDS if kw in lower_text]
        kw_bonus = min(13.0, len(kw_hits) * 4.0)

        # Slight boost for opening hook window (first 15% of video).
        intro_bonus = 6.0 if w_start < total_dur * 0.12 else 0.0

        raw_score = min(98.0, round(20.0 + energy_bonus + density_bonus + punct_bonus + kw_bonus + intro_bonus, 1))
        reasons: list[str] = []
        if energy_bonus >= 15.0:
            reasons.append("strong audio energy peak")
        if density_bonus >= 15.0:
            reasons.append("high speech pace")
        if punct_bonus >= 4.0:
            reasons.append("hook question/exclamation")
        if kw_hits:
            reasons.append(f"keywords ({', '.join(kw_hits[:2])})")
        if not reasons:
            reasons.append("steady speech density window")

        first_sentence = excerpt.split(".")[0].strip() if excerpt else ""
        hook_text = (first_sentence[:140] if first_sentence else None)
        title_snippet = " ".join((first_sentence or f"Moment at {int(w_start)}s").split()[:7])

        windows.append(
            {
                "start_seconds": w_start,
                "end_seconds": w_end,
                "title": title_snippet,
                "hook_text": hook_text,
                "reason": f"Heuristic signals: {', '.join(reasons)}.",
                "highlight_score": raw_score,
            }
        )

    suggested_tpl, tpl_reason = resolve_auto_template(
        title=title,
        transcript_data=transcript_data,
    )
    refined = validate_and_refine_highlights(
        windows,
        duration_seconds=total_dur,
        transcript_data=transcript_data,
        min_clip_seconds=min_clip_seconds,
        max_clip_seconds=max_clip_seconds,
        max_clips=max_clips,
        default_template=suggested_tpl,
    )
    return {
        "analysis_mode": "heuristic_fallback",
        "model_used": None,
        "fallback_reason": fallback_note,
        "suggested_template": suggested_tpl,
        "template_reason": tpl_reason,
        "highlights": refined,
    }


def _chunk_transcript_windows(
    segments: list[dict[str, Any]],
    duration_seconds: float,
    *,
    max_chars_per_chunk: int = 10_000,
    overlap_seconds: float = 30.0,
) -> list[tuple[float, float, list[dict[str, Any]]]]:
    """Split long transcripts into bounded overlapping time windows."""
    if not segments:
        return []

    total_chars = sum(len(str(s.get("text") or "")) + 24 for s in segments)
    if total_chars <= max_chars_per_chunk:
        return [(0.0, duration_seconds, segments)]

    windows: list[tuple[float, float, list[dict[str, Any]]]] = []
    start_idx = 0
    while start_idx < len(segments):
        chunk: list[dict[str, Any]] = []
        char_count = 0
        idx = start_idx
        while idx < len(segments):
            seg = segments[idx]
            seg_len = len(str(seg.get("text") or "")) + 24
            if chunk and char_count + seg_len > max_chars_per_chunk:
                break
            chunk.append(seg)
            char_count += seg_len
            idx += 1

        w_start = float(chunk[0].get("start", 0.0))
        w_end = float(chunk[-1].get("end", duration_seconds))
        windows.append((w_start, w_end, chunk))

        if idx >= len(segments):
            break
        # Step back to keep overlap_seconds of context across chunk boundaries.
        overlap_target = w_end - overlap_seconds
        next_start = idx
        while next_start > start_idx + 1 and float(segments[next_start - 1].get("start", 0.0)) > overlap_target:
            next_start -= 1
        start_idx = next_start

    return windows


def _build_llm_messages(
    *,
    title: str,
    window_start: float,
    window_end: float,
    segments: list[dict[str, Any]],
    audio_energy: dict[str, Any] | None,
    min_clip_seconds: int,
    max_clip_seconds: int,
    max_clips: int,
) -> list[dict[str, str]]:
    transcript_lines = []
    for seg in segments:
        s = float(seg.get("start", 0.0))
        e = float(seg.get("end", s))
        text = str(seg.get("text") or "").strip()
        if text:
            transcript_lines.append(f"[{s:.1f}-{e:.1f}] {text}")

    peaks = [
        p
        for p in ((audio_energy or {}).get("peaks") or [])
        if isinstance(p, dict)
        and float(p.get("end", 0.0)) >= window_start
        and float(p.get("start", 0.0)) <= window_end
    ]
    peaks_text = ", ".join(
        f"{p['start']:.1f}-{p['end']:.1f}s (z={p.get('max_zscore', 0)})" for p in peaks[:12]
    ) or "none"

    system_prompt = (
        "You are an expert short-form video producer (YouTube Shorts / Instagram Reels). "
        "Select the most engaging, viral-worthy self-contained moments from the transcript "
        "and audio energy peaks. Respond with STRICT JSON only — no markdown, no extra prose."
    )
    user_prompt = (
        f"Video title: {title}\n"
        f"Window: {window_start:.1f}s to {window_end:.1f}s\n"
        f"Clip length target: {min_clip_seconds}s to {max_clip_seconds}s\n"
        f"Return up to {max_clips} highlights.\n"
        f"Audio energy peaks: {peaks_text}\n\n"
        "Template choices:\n"
        "- \"gaming_split\": gaming/reaction streams with creator facecam + gameplay.\n"
        "- \"cinema_center\": podcasts, interviews, tutorials, movies, stand-up, talking-head.\n\n"
        "Required JSON schema:\n"
        "{\n"
        '  "suggested_template": "gaming_split" | "cinema_center",\n'
        '  "template_reason": "short 1-sentence reason",\n'
        '  "highlights": [\n'
        "    {\n"
        '      "start_seconds": number,\n'
        '      "end_seconds": number,\n'
        '      "title": "punchy short title",\n'
        '      "hook_text": "opening hook line",\n'
        '      "reason": "why this moment works for Shorts/Reels",\n'
        '      "highlight_score": number (0-100),\n'
        '      "suggested_template": "gaming_split" | "cinema_center"\n'
        "    }\n"
        "  ]\n"
        "}\n\n"
        "Transcript:\n"
        + "\n".join(transcript_lines)
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


async def plan_ai_highlights(
    *,
    title: str,
    duration_seconds: float,
    transcript_data: dict[str, Any] | None,
    audio_energy: dict[str, Any] | None = None,
    llm_client: OpenRouterClient | None = None,
    min_clip_seconds: int = 20,
    max_clip_seconds: int = 60,
    max_clips: int = 6,
    use_llm: bool = True,
    allow_fallback: bool = True,
) -> dict[str, Any]:
    """Score viral highlights using OpenRouter LLM with safe heuristic fallback."""
    client = llm_client if llm_client is not None else OpenRouterClient()
    if not use_llm:
        return plan_heuristic_highlights(
            title=title,
            duration_seconds=duration_seconds,
            transcript_data=transcript_data,
            audio_energy=audio_energy,
            min_clip_seconds=min_clip_seconds,
            max_clip_seconds=max_clip_seconds,
            max_clips=max_clips,
            fallback_note="use_llm=false requested; ran deterministic heuristic scorer.",
        )

    if not client.is_configured:
        if allow_fallback:
            return plan_heuristic_highlights(
                title=title,
                duration_seconds=duration_seconds,
                transcript_data=transcript_data,
                audio_energy=audio_energy,
                min_clip_seconds=min_clip_seconds,
                max_clip_seconds=max_clip_seconds,
                max_clips=max_clips,
                fallback_note="OpenRouter API key or model not configured; used heuristic fallback.",
            )
        # Let OpenRouterClient raise LLMNotConfiguredError explicitly when fallback disabled.
        await client.chat_json([{"role": "user", "content": "ping"}])

    segments = _collect_segments(transcript_data)
    windows = _chunk_transcript_windows(segments, float(duration_seconds))
    if not windows:
        return plan_heuristic_highlights(
            title=title,
            duration_seconds=duration_seconds,
            transcript_data=transcript_data,
            audio_energy=audio_energy,
            min_clip_seconds=min_clip_seconds,
            max_clip_seconds=max_clip_seconds,
            max_clips=max_clips,
            fallback_note="Transcript has no speech segments; used audio energy heuristic.",
        )

    all_candidates: list[dict[str, Any]] = []
    llm_template: str | None = None
    llm_template_reason: str | None = None
    models_used: list[str] = []

    try:
        per_window_max = max(3, min(max_clips, 6))
        for w_start, w_end, w_segs in windows:
            messages = _build_llm_messages(
                title=title,
                window_start=w_start,
                window_end=w_end,
                segments=w_segs,
                audio_energy=audio_energy,
                min_clip_seconds=min_clip_seconds,
                max_clip_seconds=max_clip_seconds,
                max_clips=per_window_max,
            )
            parsed, model_used = await client.chat_json(messages)
            if model_used and model_used not in models_used:
                models_used.append(model_used)

            if llm_template is None and parsed.get("suggested_template") in (
                "gaming_split",
                "cinema_center",
            ):
                llm_template = str(parsed["suggested_template"])
                llm_template_reason = str(parsed.get("template_reason") or "").strip() or None

            items = parsed.get("highlights")
            if isinstance(items, list):
                all_candidates.extend(items)
    except LLMError as exc:
        if allow_fallback:
            logger.warning("OpenRouter highlight scoring failed (%s); falling back to heuristic.", exc)
            return plan_heuristic_highlights(
                title=title,
                duration_seconds=duration_seconds,
                transcript_data=transcript_data,
                audio_energy=audio_energy,
                min_clip_seconds=min_clip_seconds,
                max_clip_seconds=max_clip_seconds,
                max_clips=max_clips,
                fallback_note=f"OpenRouter unavailable ({exc}); used heuristic fallback.",
            )
        raise

    suggested_tpl, tpl_reason = resolve_auto_template(
        title=title,
        transcript_data=transcript_data,
        llm_suggestion=llm_template,
        llm_reason=llm_template_reason,
    )

    refined = validate_and_refine_highlights(
        all_candidates,
        duration_seconds=duration_seconds,
        transcript_data=transcript_data,
        min_clip_seconds=min_clip_seconds,
        max_clip_seconds=max_clip_seconds,
        max_clips=max_clips,
        default_template=suggested_tpl,
    )

    if not refined and allow_fallback:
        return plan_heuristic_highlights(
            title=title,
            duration_seconds=duration_seconds,
            transcript_data=transcript_data,
            audio_energy=audio_energy,
            min_clip_seconds=min_clip_seconds,
            max_clip_seconds=max_clip_seconds,
            max_clips=max_clips,
            fallback_note="OpenRouter returned no valid highlights; used heuristic fallback.",
        )

    return {
        "analysis_mode": "openrouter_llm",
        "model_used": models_used[0] if models_used else None,
        "fallback_reason": None,
        "suggested_template": suggested_tpl,
        "template_reason": tpl_reason,
        "highlights": refined,
    }
