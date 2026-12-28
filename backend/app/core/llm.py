"""Async OpenRouter chat-completions client with retries, fallbacks & strict JSON parsing."""

from __future__ import annotations

import asyncio
import json
import logging
import re
from dataclasses import dataclass
from typing import Any

import httpx

from .config import get_settings

logger = logging.getLogger(__name__)

_TRANSIENT_STATUS_CODES = frozenset({429, 502, 503, 504})
_CODE_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)


class LLMError(RuntimeError):
    """Base error for LLM operations."""


class LLMNotConfiguredError(LLMError):
    """Raised when OPENROUTER_API_KEY or model slug is missing."""


class LLMProviderError(LLMError):
    """Raised when all configured OpenRouter models fail or return invalid responses."""


@dataclass(frozen=True, slots=True)
class LLMResponse:
    content: str
    model_used: str
    raw_usage: dict[str, Any] | None = None


def extract_json_object(raw_text: str) -> dict[str, Any]:
    """Extract and parse the first valid JSON object from raw LLM output.

    Handles plain JSON, markdown fenced code blocks (```json ... ```), and
    prose wrappers around a JSON object.
    """
    if not isinstance(raw_text, str) or not raw_text.strip():
        raise LLMProviderError("LLM returned an empty response.")

    text = raw_text.strip()

    # 1. Try direct JSON parse first.
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except ValueError:
        pass

    # 2. Try markdown fenced code blocks.
    for match in _CODE_FENCE_RE.finditer(text):
        inner = match.group(1).strip()
        try:
            parsed = json.loads(inner)
            if isinstance(parsed, dict):
                return parsed
        except ValueError:
            continue

    # 3. Balanced-brace scan to strip leading/trailing prose safely.
    start_idx = text.find("{")
    while start_idx != -1:
        depth = 0
        in_string = False
        escape = False
        for idx in range(start_idx, len(text)):
            ch = text[idx]
            if escape:
                escape = False
                continue
            if ch == "\\" and in_string:
                escape = True
                continue
            if ch == '"':
                in_string = not in_string
                continue
            if in_string:
                continue
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    candidate = text[start_idx : idx + 1]
                    try:
                        parsed = json.loads(candidate)
                        if isinstance(parsed, dict):
                            return parsed
                    except ValueError:
                        break
        start_idx = text.find("{", start_idx + 1)

    raise LLMProviderError("LLM response did not contain a valid JSON object.")


class OpenRouterClient:
    """Async httpx client for OpenRouter with ordered model fallback and bounded retries."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str | None = None,
        fallback_models: list[str] | None = None,
        timeout_seconds: float | None = None,
        app_name: str | None = None,
        site_url: str | None = None,
        max_retries_per_model: int = 2,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        settings = get_settings()
        self.api_key = (
            api_key if api_key is not None else settings.openrouter_api_key
        ).strip()
        self.base_url = (
            base_url if base_url is not None else settings.openrouter_base_url
        ).strip().rstrip("/")
        self.primary_model = (
            model if model is not None else settings.openrouter_model
        ).strip()
        self.fallback_models = [
            m.strip()
            for m in (
                fallback_models
                if fallback_models is not None
                else settings.openrouter_fallback_models_list
            )
            if m.strip()
        ]
        self.timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else settings.openrouter_timeout_seconds
        )
        self.app_name = app_name if app_name is not None else settings.openrouter_app_name
        self.site_url = site_url if site_url is not None else settings.openrouter_site_url
        self.max_retries_per_model = max(0, max_retries_per_model)
        self._transport = transport

    def model_chain(self) -> list[str]:
        chain: list[str] = []
        for candidate in [self.primary_model, *self.fallback_models]:
            if candidate and candidate not in chain:
                chain.append(candidate)
        return chain

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key and self.model_chain())

    def _safe_error(self, message: str) -> str:
        """Ensure API key can never leak into logs or exception strings."""
        if self.api_key and self.api_key in message:
            return message.replace(self.api_key, "[REDACTED]")
        return message

    async def chat_completion(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float = 0.2,
        response_format_json: bool = True,
        max_tokens: int = 2048,
    ) -> LLMResponse:
        if not self.api_key:
            raise LLMNotConfiguredError(
                "OPENROUTER_API_KEY is not configured in backend/.env."
            )
        models = self.model_chain()
        if not models:
            raise LLMNotConfiguredError(
                "OPENROUTER_MODEL is not configured in backend/.env."
            )

        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": self.site_url,
            "X-Title": self.app_name,
        }

        last_error = "No OpenRouter response received."
        async with httpx.AsyncClient(
            timeout=self.timeout_seconds,
            transport=self._transport,
        ) as client:
            for model_slug in models:
                payload: dict[str, Any] = {
                    "model": model_slug,
                    "messages": messages,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                }
                if response_format_json:
                    payload["response_format"] = {"type": "json_object"}

                for attempt in range(self.max_retries_per_model + 1):
                    try:
                        resp = await client.post(url, headers=headers, json=payload)
                    except httpx.HTTPError as exc:
                        last_error = self._safe_error(
                            f"OpenRouter request error on {model_slug}: {exc.__class__.__name__}"
                        )
                        logger.warning(
                            "OpenRouter network error model=%s attempt=%d/%d: %s",
                            model_slug,
                            attempt + 1,
                            self.max_retries_per_model + 1,
                            last_error,
                        )
                        if attempt < self.max_retries_per_model:
                            await asyncio.sleep(min(2.0, 0.4 * (2**attempt)))
                            continue
                        break

                    if resp.status_code in _TRANSIENT_STATUS_CODES:
                        last_error = f"OpenRouter HTTP {resp.status_code} on {model_slug}."
                        logger.warning(
                            "OpenRouter transient status=%d model=%s attempt=%d/%d",
                            resp.status_code,
                            model_slug,
                            attempt + 1,
                            self.max_retries_per_model + 1,
                        )
                        if attempt < self.max_retries_per_model:
                            await asyncio.sleep(min(2.0, 0.4 * (2**attempt)))
                            continue
                        break

                    if resp.status_code == 400 and response_format_json:
                        # Some models reject response_format={"type":"json_object"}; retry once without it.
                        payload.pop("response_format", None)
                        response_format_json = False
                        continue

                    if resp.status_code >= 400:
                        detail = ""
                        try:
                            err_json = resp.json()
                            err_obj = err_json.get("error")
                            if isinstance(err_obj, dict):
                                detail = str(err_obj.get("message") or "").strip()
                        except ValueError:
                            detail = ""
                        last_error = self._safe_error(
                            f"OpenRouter HTTP {resp.status_code} on {model_slug}"
                            + (f": {detail[:200]}" if detail else ".")
                        )
                        logger.warning("%s", last_error)
                        break

                    try:
                        data = resp.json()
                        choices = data.get("choices") or []
                        content = str((choices[0].get("message") or {}).get("content") or "")
                        if not content.strip():
                            raise ValueError("Empty content in choices[0].message.content")
                    except Exception as exc:
                        last_error = f"Malformed OpenRouter response on {model_slug}: {exc}"
                        logger.warning("%s", last_error)
                        break

                    usage = data.get("usage") if isinstance(data.get("usage"), dict) else None
                    resolved_model = str(data.get("model") or model_slug)
                    return LLMResponse(
                        content=content,
                        model_used=resolved_model,
                        raw_usage=usage,
                    )

        raise LLMProviderError(self._safe_error(last_error))

    async def chat_json(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float = 0.2,
        max_tokens: int = 2048,
    ) -> tuple[dict[str, Any], str]:
        response = await self.chat_completion(
            messages,
            temperature=temperature,
            response_format_json=True,
            max_tokens=max_tokens,
        )
        return extract_json_object(response.content), response.model_used
