"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { AuthShell } from "@/components/auth/AuthShell";
import { FormAlert } from "@/components/auth/FormAlert";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { ApiError } from "@/lib/apiClient";
import { registerUser } from "@/lib/auth/api";
import type { TokenResponse } from "@/lib/auth/types";

export default function SignupPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, applyTokenResponse } = useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace("/dashboard");
    }
  }, [isAuthenticated, isLoading, router]);

  function handleAuthSuccess(tokens: TokenResponse) {
    applyTokenResponse(tokens);
    router.replace("/dashboard");
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const cleanedName = fullName.trim();
    const cleanedEmail = email.trim().toLowerCase();

    if (!cleanedName) {
      setError("Please enter your full name.");
      return;
    }
    if (!cleanedEmail || !cleanedEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }

    setSubmitting(true);
    try {
      const tokens = await registerUser({
        full_name: cleanedName,
        email: cleanedEmail,
        password,
      });
      handleAuthSuccess(tokens);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Account creation failed. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Create your studio"
      subtitle="Launch your ClipGrid workspace with email or Google."
      footer={
        <>
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-violet-400 transition-colors hover:text-violet-300"
          >
            Sign in
          </Link>
        </>
      }
    >
      <div className="space-y-5">
        <GoogleSignInButton
          mode="signup"
          disabled={submitting}
          onSuccess={handleAuthSuccess}
          onError={(msg) => setError(msg)}
        />

        <div className="relative flex items-center">
          <div className="flex-grow border-t border-white/10" />
          <span className="mx-3 shrink-0 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            or sign up with email
          </span>
          <div className="flex-grow border-t border-white/10" />
        </div>

        <FormAlert message={error} />

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="signup-name"
              className="mb-1.5 block text-xs font-medium text-zinc-300"
            >
              Full name
            </label>
            <input
              id="signup-name"
              type="text"
              autoComplete="name"
              required
              maxLength={255}
              disabled={submitting}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Alex Rivera"
              className="w-full rounded-lg border border-white/10 bg-[#0d0d14] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-violet-500/70 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <div>
            <label
              htmlFor="signup-email"
              className="mb-1.5 block text-xs font-medium text-zinc-300"
            >
              Email address
            </label>
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              required
              disabled={submitting}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="creator@example.com"
              className="w-full rounded-lg border border-white/10 bg-[#0d0d14] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-violet-500/70 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <div>
            <label
              htmlFor="signup-password"
              className="mb-1.5 block text-xs font-medium text-zinc-300"
            >
              Password
            </label>
            <PasswordInput
              id="signup-password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              disabled={submitting}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
            />
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Secured with Argon2id hashing and rotating refresh tokens.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-violet-500/50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? "Creating account..." : "Create account"}
          </button>
        </form>
      </div>
    </AuthShell>
  );
}
