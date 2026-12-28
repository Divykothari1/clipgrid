"""Roman Hinglish caption transliteration stage (keeps raw transcript.json immutable)."""

from __future__ import annotations

import copy
import json
import re
from typing import Any

from app.core.llm import LLMNotConfiguredError, OpenRouterClient

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")


class CaptionScriptError(RuntimeError):
    """Raised when caption transliteration fails or cannot proceed."""


def contains_devanagari(text: str | None) -> bool:
    """Return True if ``text`` contains any Devanagari Unicode character."""
    if not text:
        return False
    return bool(DEVANAGARI_RE.search(text))


def transcript_has_devanagari(transcript_data: dict[str, Any] | None) -> bool:
    """Return True if any segment in ``transcript_data`` contains Devanagari script."""
    if not isinstance(transcript_data, dict):
        return False
    for seg in transcript_data.get("segments") or []:
        if not isinstance(seg, dict):
            continue
        if contains_devanagari(str(seg.get("text") or "")):
            return True
    return False


def _realign_word_timestamps(
    original_seg: dict[str, Any],
    transliterated_text: str,
) -> list[dict[str, Any]]:
    """Keep exact word timings when word counts match; else redistribute evenly."""
    new_words = [w for w in transliterated_text.strip().split() if w]
    if not new_words:
        return []

    orig_words = original_seg.get("words")
    if isinstance(orig_words, list) and len(orig_words) == len(new_words):
        aligned: list[dict[str, Any]] = []
        for orig_w, new_w in zip(orig_words, new_words):
            if not isinstance(orig_w, dict):
                aligned = []
                break
            aligned.append(
                {
                    "start": round(float(orig_w.get("start", original_seg.get("start", 0.0))), 3),
                    "end": round(float(orig_w.get("end", original_seg.get("end", 0.0))), 3),
                    "word": f" {new_w}",
                    "probability": orig_w.get("probability"),
                }
            )
        if aligned:
            return aligned

    seg_start = float(original_seg.get("start", 0.0))
    seg_end = max(seg_start + 0.1, float(original_seg.get("end", seg_start + 0.1)))
    step = (seg_end - seg_start) / len(new_words)

    redistributed: list[dict[str, Any]] = []
    for idx, new_w in enumerate(new_words):
        w_start = seg_start + idx * step
        w_end = seg_start + (idx + 1) * step
        redistributed.append(
            {
                "start": round(w_start, 3),
                "end": round(w_end, 3),
                "word": f" {new_w}",
                "probability": None,
            }
        )
    return redistributed


async def transliterate_transcript_to_roman_hinglish(
    transcript_data: dict[str, Any],
    llm_client: OpenRouterClient | None = None,
    *,
    batch_size: int = 25,
) -> dict[str, Any]:
    """Return a NEW transcript dict with Devanagari segments transliterated to Roman Hinglish.

    Never mutates ``transcript_data`` in place. Segments without Devanagari
    (e.g., already-English lines) pass through unchanged.
    """
    result = copy.deepcopy(transcript_data)
    segments = result.get("segments")
    if not isinstance(segments, list):
        segments = []
        result["segments"] = segments

    target_indices: list[int] = [
        idx
        for idx, seg in enumerate(segments)
        if isinstance(seg, dict) and contains_devanagari(str(seg.get("text") or ""))
    ]

    result["caption_script"] = "roman_hinglish"
    result["transliterated_segments_count"] = 0

    if not target_indices:
        result["model_used"] = None
        return result

    client = llm_client if llm_client is not None else OpenRouterClient()
    if not client.is_configured:
        raise LLMNotConfiguredError(
            "Devanagari text detected in transcript, but OPENROUTER_API_KEY / OPENROUTER_MODEL "
            "is not configured. Configure OpenRouter in backend/.env to generate Roman Hinglish captions."
        )

    models_used: list[str] = []
    transliterated_count = 0

    for offset in range(0, len(target_indices), max(1, batch_size)):
        batch_indices = target_indices[offset : offset + max(1, batch_size)]
        payload_items = [
            {"id": idx, "text": str(segments[idx].get("text") or "").strip()}
            for idx in batch_indices
        ]

        messages = [
            {
                "role": "system",
                "content": (
                    "You are a Hindi/Hinglish script transliterator. Strictly transliterate "
                    "Devanagari Hindi/Hinglish text into natural, casual Roman Hinglish "
                    "(Latin alphabet, like WhatsApp/YouTube Shorts). "
                    "Do NOT translate Hindi words into formal English. "
                    'Example: "क्या सीन है भाई" -> "kya scene hai bhai". '
                    "Keep English words, slang, punctuation, numbers, and segment IDs intact. "
                    "Respond with STRICT JSON only."
                ),
            },
            {
                "role": "user",
                "content": (
                    "Transliterate each item's `text` into Roman Hinglish and return:\n"
                    '{"segments": [{"id": <same integer id>, "text": "<roman hinglish>"}]}\n\n'
                    f"Items:\n{json.dumps(payload_items, ensure_ascii=False)}"
                ),
            },
        ]

        parsed, model_used = await client.chat_json(messages, temperature=0.1)
        if model_used and model_used not in models_used:
            models_used.append(model_used)

        returned = parsed.get("segments")
        if not isinstance(returned, list):
            raise CaptionScriptError("OpenRouter transliteration response missing 'segments' list.")

        mapped: dict[int, str] = {}
        for item in returned:
            if not isinstance(item, dict):
                continue
            raw_id = item.get("id")
            raw_text = item.get("text")
            if isinstance(raw_id, int) and isinstance(raw_text, str) and raw_text.strip():
                mapped[raw_id] = raw_text.strip()

        for idx in batch_indices:
            new_text = mapped.get(idx)
            if not new_text:
                continue
            segments[idx]["text"] = new_text
            segments[idx]["words"] = _realign_word_timestamps(segments[idx], new_text)
            transliterated_count += 1

    result["transliterated_segments_count"] = transliterated_count
    result["model_used"] = models_used[0] if models_used else None
    return result
