"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useRouter } from "next/navigation";

import { setSessionExpiredListener } from "@/lib/apiClient";
import { fetchCurrentUser, logoutUser } from "@/lib/auth/api";
import { clearSession, getSession } from "@/lib/auth/storage";
import type { TokenResponse, UserResponse } from "@/lib/auth/types";

interface AuthContextValue {
  user: UserResponse | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  applyTokenResponse: (tokens: TokenResponse) => void;
  refreshUser: () => Promise<UserResponse | null>;
  logout: (allSessions?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<UserResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setSessionExpiredListener(() => {
      setUser(null);
      if (typeof window !== "undefined") {
        const path = window.location.pathname;
        if (path !== "/login" && path !== "/signup" && path !== "/") {
          router.replace("/login");
        }
      }
    });
    return () => setSessionExpiredListener(null);
  }, [router]);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      const session = getSession();
      if (!session) {
        if (active) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }

      if (session.user && active) {
        setUser(session.user);
      }

      try {
        const verifiedUser = await fetchCurrentUser();
        if (active) setUser(verifiedUser);
      } catch {
        clearSession();
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const applyTokenResponse = useCallback((tokens: TokenResponse) => {
    setUser(tokens.user);
    setIsLoading(false);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const fresh = await fetchCurrentUser();
      setUser(fresh);
      return fresh;
    } catch {
      return null;
    }
  }, []);

  const logout = useCallback(
    async (allSessions = false) => {
      await logoutUser(allSessions);
      setUser(null);
      router.replace("/login");
    },
    [router]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      applyTokenResponse,
      refreshUser,
      logout,
    }),
    [user, isLoading, applyTokenResponse, refreshUser, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return ctx;
}
