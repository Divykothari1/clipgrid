/**
 * Plug-and-play token storage abstraction.
 *
 * Web uses localStorage inside this adapter; a future React Native / Expo
 * client can call `setTokenStorage(...)` with an AsyncStorage or SecureStore
 * implementation while reusing the exact same API and refresh-lock contract.
 */

import type { TokenResponse, UserResponse } from "./types";

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  refreshExpiresAt: string;
  user: UserResponse | null;
}

export interface TokenStorageAdapter {
  getSession(): StoredSession | null;
  setSession(session: StoredSession): void;
  updateUser(user: UserResponse): void;
  clearSession(): void;
}

const STORAGE_KEY = "clipgrid.auth.session.v1";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function parseSession(raw: string | null): StoredSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.accessToken !== "string" ||
      typeof parsed.refreshToken !== "string" ||
      !parsed.accessToken ||
      !parsed.refreshToken
    ) {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: typeof parsed.expiresAt === "string" ? parsed.expiresAt : "",
      refreshExpiresAt:
        typeof parsed.refreshExpiresAt === "string" ? parsed.refreshExpiresAt : "",
      user: parsed.user ?? null,
    };
  } catch {
    return null;
  }
}

const browserLocalStorageAdapter: TokenStorageAdapter = {
  getSession() {
    if (!isBrowser()) return null;
    try {
      return parseSession(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  },
  setSession(session) {
    if (!isBrowser()) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage quota or private-mode errors safely.
    }
  },
  updateUser(user) {
    const current = this.getSession();
    if (!current) return;
    this.setSession({ ...current, user });
  },
  clearSession() {
    if (!isBrowser()) return;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors safely.
    }
  },
};

let activeStorage: TokenStorageAdapter = browserLocalStorageAdapter;

export function setTokenStorage(adapter: TokenStorageAdapter): void {
  activeStorage = adapter;
}

export function getSession(): StoredSession | null {
  return activeStorage.getSession();
}

export function getAccessToken(): string | null {
  return activeStorage.getSession()?.accessToken ?? null;
}

export function getRefreshToken(): string | null {
  return activeStorage.getSession()?.refreshToken ?? null;
}

export function saveTokenResponse(tokens: TokenResponse): StoredSession {
  const session: StoredSession = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: tokens.expires_at,
    refreshExpiresAt: tokens.refresh_expires_at,
    user: tokens.user,
  };
  activeStorage.setSession(session);
  return session;
}

export function saveUser(user: UserResponse): void {
  activeStorage.updateUser(user);
}

export function clearSession(): void {
  activeStorage.clearSession();
}
