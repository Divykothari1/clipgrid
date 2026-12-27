/**
 * Exact TypeScript mirror of backend/app/modules/auth/schemas.py.
 */

export type AuthProviderType = "local" | "google" | (string & {});

export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  role: string;
  auth_provider: AuthProviderType;
  is_active: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_at: string;
  refresh_expires_at: string;
  user: UserResponse;
}

export interface RegisterRequest {
  full_name: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface GoogleAuthRequest {
  id_token: string;
}

export interface RefreshTokenRequest {
  refresh_token: string;
}

export interface LogoutRequest {
  refresh_token?: string | null;
  all_sessions?: boolean;
}

export interface MessageResponse {
  message: string;
}
