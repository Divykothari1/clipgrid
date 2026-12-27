/**
 * Typed auth API wrapper matching backend/app/modules/auth/router.py exactly.
 */

import { apiRequest } from "../apiClient";
import { clearSession, getRefreshToken, saveTokenResponse, saveUser } from "./storage";
import type {
  GoogleAuthRequest,
  LoginRequest,
  LogoutRequest,
  MessageResponse,
  RegisterRequest,
  TokenResponse,
  UserResponse,
} from "./types";

const AUTH_PREFIX = "/api/v1/auth";

export async function registerUser(payload: RegisterRequest): Promise<TokenResponse> {
  const tokens = await apiRequest<TokenResponse>(`${AUTH_PREFIX}/register`, {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuth: true,
  });
  saveTokenResponse(tokens);
  return tokens;
}

export async function loginUser(payload: LoginRequest): Promise<TokenResponse> {
  const tokens = await apiRequest<TokenResponse>(`${AUTH_PREFIX}/login`, {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuth: true,
  });
  saveTokenResponse(tokens);
  return tokens;
}

export async function googleSignIn(payload: GoogleAuthRequest): Promise<TokenResponse> {
  const tokens = await apiRequest<TokenResponse>(`${AUTH_PREFIX}/google`, {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuth: true,
  });
  saveTokenResponse(tokens);
  return tokens;
}

export async function fetchCurrentUser(): Promise<UserResponse> {
  const user = await apiRequest<UserResponse>(`${AUTH_PREFIX}/me`, {
    method: "GET",
  });
  saveUser(user);
  return user;
}

export async function logoutUser(allSessions = false): Promise<MessageResponse | null> {
  const refreshToken = getRefreshToken();
  const payload: LogoutRequest = {
    refresh_token: refreshToken,
    all_sessions: allSessions,
  };

  let result: MessageResponse | null = null;
  try {
    result = await apiRequest<MessageResponse>(`${AUTH_PREFIX}/logout`, {
      method: "POST",
      body: JSON.stringify(payload),
      skipAuth: true,
    });
  } catch {
    // Always clear local session even if backend logout fails or is unreachable.
  } finally {
    clearSession();
  }
  return result;
}
