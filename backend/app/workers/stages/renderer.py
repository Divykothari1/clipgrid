"""Stage 5 (RENDER_9x16): Dual 9:16 FFmpeg render engine with .ass captions & PART badge.

Templates:
- ``gaming_split``: 30% / 40% / 30% (576 / 768 / 576 px) vertical split
  (facecam / gameplay / blurred caption band).
- ``cinema_center``: Centered 16:9 frame over blurred 1080x1920 background.

Windows safety:
- Never uses ``shell=True``.
- Never passes ``C:\\...`` paths into FFmpeg ``ass=`` filters (drive colons break
  libass); writes ``captions.ass`` into a temporary work directory and invokes
  FFmpeg with ``cwd=<work_dir>`` and the relative filename ``ass=captions.ass``.
"""

from __future__ import annotations

import json
import logging
import shutil
import subprocess
import tempfile
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_NVENC_PROBE_LOCK = threading.Lock()
_NVENC_AVAILABLE_CACHE: bool | None = None

DEFAULT_FACECAM_BOX: dict[str, float] = {"x": 0.02, "y": 0.02, "w": 0.28, "h": 0.35}
_GPU_ENCODER_ERROR_MARKERS: tuple[str, ...] = (
    "nvenc",
    "cuda",
    "cannot load",
    "no capable devices",
    "out of memory",
    "unsupported device",
    "driver",
    "openencodesessionex",
)


class RenderError(RuntimeError):
    """Raised when FFmpeg 9:16 rendering or thumbnail generation fails."""


@dataclass(frozen=True, slots=True)
class VideoStreamInfo:
    width: int
    height: int
    duration_seconds: float | None
    has_audio: bool


@dataclass(frozen=True, slots=True)
class RenderResult:
    output_path: Path
    thumbnail_path: Path
    encoder_used: str
    file_size_bytes: int


def _even_floor(value: int, minimum: int = 2) -> int:
    floored = value - (value % 2)
    return max(minimum, floored)


def resolve_template_type(template_type: str | None) -> str:
    """Resolve ``auto`` to a concrete template for Phase 3 rendering."""
    cleaned = (template_type or "auto").strip().lower()
    if cleaned in ("gaming_split", "cinema_center"):
        return cleaned
    # TODO(phase-4): Use AI scene/facecam detection to choose gaming_split vs cinema_center.
    return "cinema_center"


def probe_video_info(file_path: str | Path) -> VideoStreamInfo:
    """Probe source width, height, duration, and audio presence via ffprobe."""
    target = Path(file_path).resolve()
    if not target.is_file():
        raise RenderError(f"Source video not found: {target.name}")

    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        str(target),
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    except FileNotFoundError as exc:
        raise RenderError("ffprobe is not installed or not on PATH.") from exc
    except subprocess.TimeoutExpired as exc:
        raise RenderError("ffprobe timed out inspecting source video.") from exc

    if res.returncode != 0:
        raise RenderError(f"ffprobe failed on {target.name}: {res.stderr.strip()}")

    try:
        data = json.loads(res.stdout)
    except ValueError as exc:
        raise RenderError("ffprobe returned invalid JSON.") from exc

    streams = data.get("streams") or []
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    if video_stream is None:
        raise RenderError("Source media has no video stream.")

    width = _even_floor(int(video_stream.get("width") or 1280))
    height = _even_floor(int(video_stream.get("height") or 720))
    has_audio = any(s.get("codec_type") == "audio" for s in streams)

    raw_duration = (data.get("format") or {}).get("duration") or video_stream.get("duration")
    duration: float | None = None
    if raw_duration is not None and str(raw_duration).upper() != "N/A":
        try:
            parsed = float(raw_duration)
            if parsed > 0:
                duration = parsed
        except ValueError:
            duration = None

    return VideoStreamInfo(
        width=width,
        height=height,
        duration_seconds=duration,
        has_audio=has_audio,
    )


def probe_nvenc_available(*, force_refresh: bool = False) -> bool:
    """Probe whether ``h264_nvenc`` actually works on this host (cached once)."""
    global _NVENC_AVAILABLE_CACHE
    with _NVENC_PROBE_LOCK:
        if _NVENC_AVAILABLE_CACHE is not None and not force_refresh:
            return _NVENC_AVAILABLE_CACHE

        cmd = [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=256x256:d=0.5",
            "-frames:v",
            "5",
            "-c:v",
            "h264_nvenc",
            "-pix_fmt",
            "yuv420p",
            "-f",
            "null",
            "-",
        ]
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=20, check=False)
            available = res.returncode == 0
        except Exception:
            available = False

        _NVENC_AVAILABLE_CACHE = available
        logger.info("FFmpeg h264_nvenc runtime probe: available=%s", available)
        return available


def choose_video_encoder(requested: str = "auto") -> list[str]:
    """Return ordered encoder candidates to try (e.g. ``['h264_nvenc', 'libx264']``)."""
    mode = (requested or "auto").strip().lower()
    if mode == "x264":
        return ["libx264"]
    if mode == "nvenc":
        return ["h264_nvenc", "libx264"]
    if probe_nvenc_available():
        return ["h264_nvenc", "libx264"]
    return ["libx264"]


def _format_ass_time(seconds: float) -> str:
    safe = max(0.0, seconds)
    total_cs = int(round(safe * 100.0))
    cs = total_cs % 100
    total_s = total_cs // 100
    s = total_s % 60
    total_m = total_s // 60
    m = total_m % 60
    h = total_m // 60
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _escape_ass_text(text: str) -> str:
    return (
        text.replace("\\", r"\\")
        .replace("{", r"\{")
        .replace("}", r"\}")
        .replace("\r\n", " ")
        .replace("\n", " ")
        .strip()
    )


def _chunk_text_len(items: list[tuple[float, float, str]]) -> int:
    return sum(len(w) for _, _, w in items) + max(0, len(items) - 1)


def _group_words_into_chunks(
    words: list[dict[str, Any]],
    *,
    clip_start: float,
    clip_end: float,
    max_words: int = 4,
    max_total_chars: int = 42,
    max_line_chars: int = 24,
    pause_break_seconds: float = 0.45,
) -> list[list[tuple[float, float, str]]]:
    """Group timed words into readable, character-bounded chunks with orphan merging."""
    clipped: list[tuple[float, float, str]] = []
    for w in words:
        if not isinstance(w, dict):
            continue
        w_start = w.get("start")
        w_end = w.get("end")
        raw_word = str(w.get("word") or "").strip()
        if not raw_word or not isinstance(w_start, (int, float)) or not isinstance(w_end, (int, float)):
            continue
        ws = float(w_start)
        we = float(w_end)
        if we <= clip_start or ws >= clip_end:
            continue
        rel_start = max(0.0, ws - clip_start)
        rel_end = min(clip_end - clip_start, max(rel_start + 0.06, we - clip_start))
        clipped.append((rel_start, rel_end, raw_word))

    chunks: list[list[tuple[float, float, str]]] = []
    current: list[tuple[float, float, str]] = []
    for item in clipped:
        if current:
            gap = item[0] - current[-1][1]
            proposed_len = _chunk_text_len(current) + 1 + len(item[2])
            if (
                gap >= pause_break_seconds
                or len(current) >= max_words
                or proposed_len > max_total_chars
            ):
                chunks.append(current)
                current = []
        current.append(item)
        if item[2].endswith((".", "?", "!")):
            chunks.append(current)
            current = []
    if current:
        chunks.append(current)

    # Orphan 1-word pass: merge lonely single-word flashes into an adjacent chunk
    # when separated by a short pause and within character limits.
    merged: list[list[tuple[float, float, str]]] = []
    idx = 0
    while idx < len(chunks):
        chunk = chunks[idx]
        if len(chunk) == 1:
            word_item = chunk[0]
            can_merge_prev = False
            if merged:
                prev = merged[-1]
                prev_gap = word_item[0] - prev[-1][1]
                prev_len = _chunk_text_len(prev) + 1 + len(word_item[2])
                if (
                    prev_gap < pause_break_seconds
                    and prev_len <= max_total_chars
                    and not prev[-1][2].endswith((".", "?", "!"))
                ):
                    can_merge_prev = True

            can_merge_next = False
            if not can_merge_prev and idx + 1 < len(chunks):
                nxt = chunks[idx + 1]
                next_gap = nxt[0][0] - word_item[1]
                next_len = len(word_item[2]) + 1 + _chunk_text_len(nxt)
                if (
                    next_gap < pause_break_seconds
                    and next_len <= max_total_chars
                    and not word_item[2].endswith((".", "?", "!"))
                ):
                    can_merge_next = True

            if can_merge_prev:
                merged[-1] = [*merged[-1], word_item]
                idx += 1
                continue
            if can_merge_next:
                chunks[idx + 1] = [word_item, *chunks[idx + 1]]
                idx += 1
                continue

            # Even across punctuation, avoid flashing a tiny word immediately before a long line
            # when it fits comfortably on line 1 without blowing past max_total_chars.
            if idx + 1 < len(chunks):
                nxt = chunks[idx + 1]
                next_gap = nxt[0][0] - word_item[1]
                if (
                    next_gap < 0.25
                    and len(word_item[2]) + 1 + len(nxt[0][2]) <= max_line_chars
                    and len(word_item[2]) + 1 + _chunk_text_len(nxt) <= max_total_chars
                ):
                    chunks[idx + 1] = [word_item, *chunks[idx + 1]]
                    idx += 1
                    continue

        merged.append(chunk)
        idx += 1

    return merged


def _split_chunk_into_balanced_lines(
    words: list[str],
    *,
    max_line_chars: int = 24,
) -> int | None:
    """Return index where to insert ``\\N`` for 2 balanced lines, or ``None`` if 1 line fits."""
    if len(words) < 2:
        return None
    full_len = sum(len(w) for w in words) + (len(words) - 1)
    if full_len <= max_line_chars:
        return None

    best_split: int | None = None
    best_score: tuple[int, int] | None = None
    for split_idx in range(1, len(words)):
        left_len = sum(len(w) for w in words[:split_idx]) + (split_idx - 1)
        right_len = sum(len(w) for w in words[split_idx:]) + (len(words) - split_idx - 1)
        overflow = max(0, left_len - max_line_chars) + max(0, right_len - max_line_chars)
        imbalance = abs(left_len - right_len)
        score = (overflow, imbalance)
        if best_score is None or score < best_score:
            best_score = score
            best_split = split_idx
    return best_split


def _wrap_plain_text_lines(text: str, *, max_line_chars: int = 24) -> list[str]:
    """Wrap segment-level caption text into chunks of at most 2 lines <= max_line_chars."""
    words = text.split()
    if not words:
        return []
    lines: list[str] = []
    current: list[str] = []
    for word in words:
        if current and len(" ".join(current)) + 1 + len(word) > max_line_chars:
            lines.append(" ".join(current))
            current = [word]
        else:
            current.append(word)
    if current:
        lines.append(" ".join(current))

    events: list[str] = []
    for i in range(0, len(lines), 2):
        events.append(r"\N".join(lines[i : i + 2]))
    return events


def generate_ass_subtitles(
    *,
    transcript_data: dict[str, Any] | None,
    clip_start: float,
    clip_end: float,
    template_type: str,
    part_number: int,
    total_parts: int,
    font_name: str = "Arial",
    output_width: int = 1080,
    output_height: int = 1920,
    show_part_badge: bool = True,
    show_captions: bool = True,
    uppercase_captions: bool = True,
    highlight_color_bgr: str = "&H0015CCFA&",  # warm amber-gold in ASS BGR
    words_per_chunk: int = 4,
    max_line_chars: int = 24,
    max_total_chars: int = 42,
) -> str:
    """Generate a valid ASS subtitle script with character-aware wrapping and PART X/N badge."""
    clip_duration = max(0.2, clip_end - clip_start)
    resolved_template = resolve_template_type(template_type)
    safe_font = font_name.strip() or "Arial"

    # Caption safe zones:
    # - gaming_split bottom 30% band is y=1344..1920 -> MarginV=235 centers cleanly inside it.
    # - cinema_center 16:9 sits at y=656..1264 -> MarginV=310 centers cleanly in the lower blur band.
    caption_margin_v = 235 if resolved_template == "gaming_split" else 310
    badge_margin_v = 84

    lines: list[str] = [
        "[Script Info]",
        "Title: ClipGrid 9x16 Captions",
        "ScriptType: v4.00+",
        f"PlayResX: {output_width}",
        f"PlayResY: {output_height}",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        (
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
            "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
            "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
            "Alignment, MarginL, MarginR, MarginV, Encoding"
        ),
        (
            f"Style: Caption,{safe_font},52,&H00FFFFFF,&H0000FFFF,&H0008080D,&HA0000000,"
            f"-1,0,0,0,100,100,0.5,0,1,6,3,2,80,80,{caption_margin_v},1"
        ),
        (
            f"Style: PartBadge,{safe_font},38,&H00FFFFFF,&H00FFFFFF,&H005B21B6,&HC8141024,"
            f"-1,0,0,0,100,100,2,0,3,14,0,8,40,40,{badge_margin_v},1"
        ),
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]

    if show_part_badge:
        badge_text = _escape_ass_text(f"PART {part_number}/{total_parts}")
        lines.append(
            f"Dialogue: 2,{_format_ass_time(0.0)},{_format_ass_time(clip_duration)},"
            f"PartBadge,,0,0,0,,{badge_text}"
        )

    if show_captions and isinstance(transcript_data, dict):
        segments = transcript_data.get("segments")
        if isinstance(segments, list):
            for seg in segments:
                if not isinstance(seg, dict):
                    continue
                seg_start = seg.get("start")
                seg_end = seg.get("end")
                if not isinstance(seg_start, (int, float)) or not isinstance(seg_end, (int, float)):
                    continue
                if float(seg_end) <= clip_start or float(seg_start) >= clip_end:
                    continue

                words = seg.get("words")
                if isinstance(words, list) and words:
                    chunks = _group_words_into_chunks(
                        words,
                        clip_start=clip_start,
                        clip_end=clip_end,
                        max_words=words_per_chunk,
                        max_total_chars=max_total_chars,
                        max_line_chars=max_line_chars,
                    )
                    for chunk in chunks:
                        display_words = [
                            _escape_ass_text(raw_w.upper() if uppercase_captions else raw_w)
                            for _, _, raw_w in chunk
                        ]
                        split_idx = _split_chunk_into_balanced_lines(
                            display_words,
                            max_line_chars=max_line_chars,
                        )
                        for active_idx, (w_start, w_end, _) in enumerate(chunk):
                            rendered_tokens: list[str] = []
                            for idx, clean in enumerate(display_words):
                                if idx == active_idx:
                                    rendered_tokens.append(
                                        f"{{\\c{highlight_color_bgr}}}{clean}{{\\c&H00FFFFFF&}}"
                                    )
                                else:
                                    rendered_tokens.append(clean)

                            if split_idx is not None:
                                line1 = " ".join(rendered_tokens[:split_idx])
                                line2 = " ".join(rendered_tokens[split_idx:])
                                payload = f"{line1}\\N{line2}"
                            else:
                                payload = " ".join(rendered_tokens)

                            lines.append(
                                f"Dialogue: 1,{_format_ass_time(w_start)},"
                                f"{_format_ass_time(w_end)},Caption,,0,0,0,,{payload}"
                            )
                else:
                    text = str(seg.get("text") or "").strip()
                    if not text:
                        continue
                    rel_start = max(0.0, float(seg_start) - clip_start)
                    rel_end = min(clip_duration, max(rel_start + 0.1, float(seg_end) - clip_start))
                    formatted_text = text.upper() if uppercase_captions else text
                    wrapped_events = _wrap_plain_text_lines(
                        formatted_text,
                        max_line_chars=max_line_chars,
                    )
                    if not wrapped_events:
                        continue
                    span = (rel_end - rel_start) / len(wrapped_events)
                    for ev_idx, ev_text in enumerate(wrapped_events):
                        ev_start = rel_start + ev_idx * span
                        ev_end = rel_start + (ev_idx + 1) * span
                        escaped_ev = r"\N".join(
                            _escape_ass_text(part) for part in ev_text.split(r"\N")
                        )
                        lines.append(
                            f"Dialogue: 1,{_format_ass_time(ev_start)},"
                            f"{_format_ass_time(ev_end)},Caption,,0,0,0,,{escaped_ev}"
                        )

    return "\n".join(lines) + "\n"


def _compute_crop_expr(
    box: dict[str, Any] | None,
    src_width: int,
    src_height: int,
    fallback: dict[str, float],
) -> tuple[int, int, int, int]:
    """Convert normalized {x, y, w, h} box into clamped even pixel coordinates."""
    raw = box if isinstance(box, dict) else fallback

    def _clamp(val: Any, default: float, lo: float, hi: float) -> float:
        try:
            f = float(val)
        except (TypeError, ValueError):
            f = default
        return max(lo, min(hi, f))

    nx = _clamp(raw.get("x"), fallback["x"], 0.0, 0.95)
    ny = _clamp(raw.get("y"), fallback["y"], 0.0, 0.95)
    nw = _clamp(raw.get("w"), fallback["w"], 0.05, 1.0 - nx)
    nh = _clamp(raw.get("h"), fallback["h"], 0.05, 1.0 - ny)

    px = _even_floor(int(nx * src_width), minimum=0)
    py = _even_floor(int(ny * src_height), minimum=0)
    pw = _even_floor(min(src_width - px, int(nw * src_width)), minimum=2)
    ph = _even_floor(min(src_height - py, int(nh * src_height)), minimum=2)
    return pw, ph, px, py


def build_filter_complex(
    *,
    template_type: str,
    src_width: int,
    src_height: int,
    out_width: int = 1080,
    out_height: int = 1920,
    render_config: dict[str, Any] | None = None,
    ass_filename: str | None = "captions.ass",
) -> str:
    """Build FFmpeg ``-filter_complex`` string for ``gaming_split`` or ``cinema_center``."""
    cfg = render_config if isinstance(render_config, dict) else {}
    resolved = resolve_template_type(template_type)
    raw_blur = cfg.get("blur_strength", 24)
    try:
        blur_radius = max(4, min(40, int(raw_blur)))
    except (TypeError, ValueError):
        blur_radius = 24

    sub_suffix = f",ass={ass_filename}" if ass_filename else ""

    if resolved == "gaming_split":
        # 30% / 40% / 30% vertical split -> 576 / 768 / 576 px at 1080x1920
        top_h = _even_floor(int(round(out_height * 0.30)))
        mid_h = _even_floor(int(round(out_height * 0.40)))
        bot_h = _even_floor(out_height - top_h - mid_h)

        cam_w, cam_h, cam_x, cam_y = _compute_crop_expr(
            cfg.get("facecam_box"), src_width, src_height, DEFAULT_FACECAM_BOX
        )
        gameplay_box = cfg.get("gameplay_box")
        if isinstance(gameplay_box, dict):
            gp_w, gp_h, gp_x, gp_y = _compute_crop_expr(
                gameplay_box,
                src_width,
                src_height,
                {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0},
            )
            gp_crop = f"crop={gp_w}:{gp_h}:{gp_x}:{gp_y},"
        else:
            gp_crop = ""

        return (
            f"[0:v]split=3[vcam][vplay][vbg];"
            f"[vcam]crop={cam_w}:{cam_h}:{cam_x}:{cam_y},"
            f"scale={out_width}:{top_h}:force_original_aspect_ratio=increase,"
            f"crop={out_width}:{top_h},setsar=1[top];"
            f"[vplay]{gp_crop}"
            f"scale={out_width}:{mid_h}:force_original_aspect_ratio=increase,"
            f"crop={out_width}:{mid_h},setsar=1[mid];"
            f"[vbg]scale={out_width}:{bot_h}:force_original_aspect_ratio=increase,"
            f"crop={out_width}:{bot_h},boxblur=luma_radius={blur_radius}:luma_power=2,"
            f"eq=brightness=-0.18,setsar=1[bot];"
            f"[top][mid][bot]vstack=inputs=3{sub_suffix}[vout]"
        )

    # cinema_center: centered 16:9 frame over strongly blurred full 9:16 backdrop
    return (
        f"[0:v]split=2[vbg][vfg];"
        f"[vbg]scale={out_width}:{out_height}:force_original_aspect_ratio=increase,"
        f"crop={out_width}:{out_height},boxblur=luma_radius={blur_radius}:luma_power=2,"
        f"eq=brightness=-0.18,setsar=1[bg];"
        f"[vfg]scale={out_width}:-2:force_original_aspect_ratio=decrease,setsar=1[fg];"
        f"[bg][fg]overlay=(W-w)/2:(H-h)/2{sub_suffix}[vout]"
    )


def _encoder_args(encoder: str) -> list[str]:
    if encoder == "h264_nvenc":
        return [
            "-c:v",
            "h264_nvenc",
            "-preset",
            "p4",
            "-cq",
            "23",
            "-b:v",
            "0",
            "-pix_fmt",
            "yuv420p",
        ]
    return [
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
    ]


def _is_gpu_encoder_error(stderr: str) -> bool:
    lower = stderr.lower()
    return any(marker in lower for marker in _GPU_ENCODER_ERROR_MARKERS)


def generate_thumbnail(
    video_path: Path,
    thumbnail_path: Path,
    duration_seconds: float,
    *,
    width: int = 540,
    height: int = 960,
) -> Path:
    """Capture a JPEG thumbnail from ~25% into the rendered clip."""
    seek_at = max(0.0, round(duration_seconds * 0.25, 3))
    thumbnail_path.parent.mkdir(parents=True, exist_ok=True)
    temp_thumb = thumbnail_path.with_name(f".{thumbnail_path.name}.part.jpg")

    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{seek_at:.3f}",
        "-i",
        str(video_path),
        "-frames:v",
        "1",
        "-vf",
        f"scale={width}:{height}:force_original_aspect_ratio=decrease",
        "-q:v",
        "4",
        str(temp_thumb),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    if res.returncode != 0 or not temp_thumb.is_file() or temp_thumb.stat().st_size == 0:
        temp_thumb.unlink(missing_ok=True)
        # Fallback to first frame
        cmd[3] = "0.000"
        res2 = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
        if res2.returncode != 0 or not temp_thumb.is_file() or temp_thumb.stat().st_size == 0:
            temp_thumb.unlink(missing_ok=True)
            raise RenderError(f"Thumbnail generation failed: {res2.stderr.strip()[-200:]}")

    temp_thumb.replace(thumbnail_path)
    return thumbnail_path


def render_clip_9x16(
    *,
    source_path: str | Path,
    output_path: str | Path,
    thumbnail_path: str | Path,
    start_seconds: float,
    end_seconds: float,
    part_number: int,
    total_parts: int,
    template_type: str,
    render_config: dict[str, Any] | None = None,
    transcript_data: dict[str, Any] | None = None,
    caption_script: str = "original",
    roman_transcript_data: dict[str, Any] | None = None,
    requested_encoder: str = "auto",
    out_width: int = 1080,
    out_height: int = 1920,
    out_fps: int = 30,
    subtitle_font: str = "Arial",
) -> RenderResult:
    """Render a vertical 9:16 MP4 clip + JPEG thumbnail with safe Windows libass handling."""
    src = Path(source_path).resolve()
    dest = Path(output_path).resolve()
    thumb = Path(thumbnail_path).resolve()

    duration = max(0.2, float(end_seconds) - float(start_seconds))
    info = probe_video_info(src)
    cfg = render_config if isinstance(render_config, dict) else {}

    show_part_badge = bool(cfg.get("show_part_badge", cfg.get("part_badge", True)))
    show_captions = bool(cfg.get("show_captions", True))
    use_ass = show_part_badge or show_captions

    effective_script = (caption_script or cfg.get("caption_script") or "original").strip().lower()
    effective_transcript = transcript_data
    if effective_script == "roman_hinglish":
        if roman_transcript_data is None:
            raise RenderError(
                "Roman Hinglish captions requested, but transcript_roman_hinglish.json is missing. "
                "Generate Roman Hinglish captions first."
            )
        effective_transcript = roman_transcript_data

    resolved_template = resolve_template_type(template_type)
    dest.parent.mkdir(parents=True, exist_ok=True)
    thumb.parent.mkdir(parents=True, exist_ok=True)

    work_dir = Path(tempfile.mkdtemp(prefix="clipgrid_render_"))
    temp_out = work_dir / "output.mp4"
    ass_filename = "captions.ass" if use_ass else None

    try:
        if use_ass and ass_filename:
            ass_content = generate_ass_subtitles(
                transcript_data=effective_transcript,
                clip_start=float(start_seconds),
                clip_end=float(end_seconds),
                template_type=resolved_template,
                part_number=part_number,
                total_parts=total_parts,
                font_name=subtitle_font,
                output_width=out_width,
                output_height=out_height,
                show_part_badge=show_part_badge,
                show_captions=show_captions,
            )
            (work_dir / ass_filename).write_text(ass_content, encoding="utf-8")

        filter_complex = build_filter_complex(
            template_type=resolved_template,
            src_width=info.width,
            src_height=info.height,
            out_width=out_width,
            out_height=out_height,
            render_config=cfg,
            ass_filename=ass_filename,
        )

        encoders = choose_video_encoder(requested_encoder)
        used_encoder: str | None = None
        last_stderr = ""

        for idx, encoder in enumerate(encoders):
            temp_out.unlink(missing_ok=True)
            cmd = [
                "ffmpeg",
                "-y",
                "-ss",
                f"{max(0.0, float(start_seconds)):.3f}",
                "-i",
                str(src),
                "-t",
                f"{duration:.3f}",
                "-filter_complex",
                filter_complex,
                "-map",
                "[vout]",
            ]
            if info.has_audio:
                cmd.extend(["-map", "0:a:0?", "-c:a", "aac", "-b:a", "128k", "-ar", "48000"])
            else:
                cmd.append("-an")

            cmd.extend(
                [
                    "-r",
                    str(out_fps),
                    *_encoder_args(encoder),
                    "-movflags",
                    "+faststart",
                    str(temp_out),
                ]
            )

            try:
                res = subprocess.run(
                    cmd,
                    cwd=str(work_dir),
                    capture_output=True,
                    text=True,
                    timeout=900,
                    check=False,
                )
            except FileNotFoundError as exc:
                raise RenderError("ffmpeg is not installed or not on PATH.") from exc
            except subprocess.TimeoutExpired as exc:
                raise RenderError("FFmpeg render timed out after 15 minutes.") from exc

            if res.returncode == 0 and temp_out.is_file() and temp_out.stat().st_size > 0:
                used_encoder = encoder
                break

            last_stderr = (res.stderr or "").strip()
            has_fallback = idx < len(encoders) - 1
            if has_fallback and encoder == "h264_nvenc" and _is_gpu_encoder_error(last_stderr):
                logger.warning(
                    "h264_nvenc failed for part %d/%d; falling back to libx264.",
                    part_number,
                    total_parts,
                )
                continue
            break

        if used_encoder is None or not temp_out.is_file():
            tail = " ".join(last_stderr.splitlines()[-5:]) if last_stderr else "Unknown FFmpeg error."
            raise RenderError(f"FFmpeg 9:16 render failed: {tail}")

        temp_dest = dest.with_name(f".{dest.name}.part")
        shutil.copyfile(temp_out, temp_dest)
        temp_dest.replace(dest)

        generate_thumbnail(dest, thumb, duration)

        return RenderResult(
            output_path=dest,
            thumbnail_path=thumb,
            encoder_used=used_encoder,
            file_size_bytes=dest.stat().st_size,
        )
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
