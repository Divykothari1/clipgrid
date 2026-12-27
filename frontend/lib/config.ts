/**
 * Centralized frontend runtime configuration.
 * All NEXT_PUBLIC_* environment reads live here.
 */

function normalizeBaseUrl(raw: string | undefined): string {
  const fallback = "http://localhost:8000";
  const value = (raw ?? fallback).trim();
  return (value || fallback).replace(/\/+$/, "");
}

export const config = {
  apiBaseUrl: normalizeBaseUrl(process.env.NEXT_PUBLIC_API_URL),
  googleClientId: (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim(),
} as const;

export function isGoogleAuthConfigured(): boolean {
  return config.googleClientId.length > 0;
}
