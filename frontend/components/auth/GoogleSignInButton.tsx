"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { ApiError } from "@/lib/apiClient";
import { googleSignIn } from "@/lib/auth/api";
import type { TokenResponse } from "@/lib/auth/types";
import { config, isGoogleAuthConfigured } from "@/lib/config";

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleIdentityApi {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: {
          theme?: "outline" | "filled_blue" | "filled_black";
          size?: "large" | "medium" | "small";
          shape?: "rectangular" | "pill" | "circle" | "square";
          text?: "signin_with" | "signup_with" | "continue_with" | "signin";
          width?: number;
          logo_alignment?: "left" | "center";
        }
      ) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityApi;
  }
}

const GSI_SCRIPT_ID = "google-identity-services-script";
const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

function loadGoogleScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("Google Sign-In requires a browser environment."));
      return;
    }
    if (window.google?.accounts?.id) {
      resolve();
      return;
    }

    const existing = document.getElementById(GSI_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Google Sign-In script.")),
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.id = GSI_SCRIPT_ID;
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("Failed to load Google Identity Services."));
    document.head.appendChild(script);
  });
}

interface GoogleSignInButtonProps {
  mode?: "signin" | "signup";
  onSuccess: (tokens: TokenResponse) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}

export function GoogleSignInButton({
  mode = "signin",
  onSuccess,
  onError,
  disabled = false,
}: GoogleSignInButtonProps) {
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  const [scriptState, setScriptState] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [isExchanging, setIsExchanging] = useState(false);

  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;

  const configured = isGoogleAuthConfigured();

  useEffect(() => {
    if (!configured) return;

    let cancelled = false;

    async function init() {
      try {
        await loadGoogleScript();
        if (cancelled || !window.google?.accounts?.id || !buttonContainerRef.current) {
          return;
        }

        window.google.accounts.id.initialize({
          client_id: config.googleClientId,
          callback: async (response: GoogleCredentialResponse) => {
            if (!response.credential) {
              onErrorRef.current("Google did not return an ID token.");
              return;
            }
            setIsExchanging(true);
            try {
              const tokens = await googleSignIn({
                id_token: response.credential,
              });
              onSuccessRef.current(tokens);
            } catch (err) {
              const message =
                err instanceof ApiError
                  ? err.detail
                  : "Google sign-in failed. Please try again.";
              onErrorRef.current(message);
            } finally {
              setIsExchanging(false);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        const container = buttonContainerRef.current;
        container.innerHTML = "";
        const width = Math.max(240, Math.min(380, container.offsetWidth || 340));

        window.google.accounts.id.renderButton(container, {
          theme: "filled_black",
          size: "large",
          shape: "rectangular",
          text: mode === "signup" ? "signup_with" : "continue_with",
          width,
          logo_alignment: "center",
        });

        if (!cancelled) setScriptState("ready");
      } catch {
        if (!cancelled) setScriptState("error");
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [configured, mode]);

  if (!configured) {
    return (
      <div className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-center">
        <p className="text-xs font-medium text-zinc-400">
          Google Sign-In unavailable
        </p>
        <p className="mt-0.5 text-[11px] text-zinc-500">
          Set <code className="font-mono text-zinc-400">NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> in{" "}
          <code className="font-mono text-zinc-400">frontend/.env.local</code> to enable.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full">
      <div
        className={`flex min-h-[42px] w-full items-center justify-center overflow-hidden rounded-lg transition-opacity ${
          disabled || isExchanging ? "pointer-events-none opacity-55" : ""
        }`}
      >
        <div
          ref={buttonContainerRef}
          className="flex w-full justify-center"
        />
      </div>

      {scriptState === "loading" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#0d0d14] text-xs text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
          Loading Google Sign-In...
        </div>
      )}

      {isExchanging && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 rounded-lg border border-violet-500/30 bg-[#0d0d14]/90 text-xs text-zinc-200 backdrop-blur-sm">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
          Verifying with ClipGrid...
        </div>
      )}

      {scriptState === "error" && (
        <div className="mt-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-center text-xs text-amber-200">
          Unable to load Google Identity Services. Use email/password instead.
        </div>
      )}
    </div>
  );
}
