"use client";

import { useState, FormEvent, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";

function ResetForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    setError("");
    const e: Record<string, string> = {};
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      e.password = "Password must be at least 8 characters with letters and numbers.";
    }
    if (confirmPassword !== password) e.confirmPassword = "Passwords do not match.";
    setErrors(e);
    if (Object.keys(e).length > 0) return;

    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) setErrors(data.errors);
        else setError(data.error ?? "Reset failed.");
        return;
      }
      setDone(true);
      setTimeout(() => router.replace("/login"), 2200);
    } catch {
      setError("Network error — please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div className="card p-6 text-sm space-y-3 w-full max-w-md">
        <p style={{ color: "var(--danger)" }}>This reset link is missing its token.</p>
        <Link href="/forgot-password" className="btn btn-secondary">Request a new link</Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md">
      <div className="flex flex-col items-center mb-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/cortex-logo-sm.png" alt="CORTEX 5+" width={44} height={44} className="w-11 h-11 rounded-xl mb-3" />
        <h1 className="text-2xl font-semibold" style={{ color: "var(--text)" }}>Choose a new password</h1>
      </div>
      <form onSubmit={onSubmit} className="card p-6 space-y-4">
        {error && <div className="rounded-lg px-3 py-2.5 text-sm" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>{error}</div>}
        {done ? (
          <div className="rounded-lg px-3 py-2.5 text-sm" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
            Password updated. All sessions were signed out — redirecting you to sign in…
          </div>
        ) : (
          <>
            <label className="block">
              <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>New password</span>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              {errors.password && <span className="block text-xs mt-1.5" style={{ color: "var(--danger)" }}>{errors.password}</span>}
            </label>
            <label className="block">
              <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>Confirm password</span>
              <input className="input" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
              {errors.confirmPassword && <span className="block text-xs mt-1.5" style={{ color: "var(--danger)" }}>{errors.confirmPassword}</span>}
            </label>
            <button className="btn btn-primary w-full py-2.5" disabled={loading}>
              {loading && <Loader2 size={16} className="animate-spin" />} Reset password
            </button>
          </>
        )}
      </form>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="relative flex-1 flex items-center justify-center py-10 sm:py-14 px-4 sm:px-5 overflow-hidden">
      <div className="landing-orb w-[380px] h-[380px] -top-48 -right-28" style={{ background: "var(--accent)" }} aria-hidden />
      <Suspense fallback={<div className="skeleton w-80 h-64 max-w-full" />}>
        <ResetForm />
      </Suspense>
    </main>
  );
}
