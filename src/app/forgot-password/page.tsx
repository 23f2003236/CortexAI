"use client";

import { useState, FormEvent } from "react";
import Link from "next/link";
import { Loader2, MailCheck, Copy } from "lucide-react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<{ resetUrl?: string } | null>(null);
  const [error, setError] = useState("");

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "Something went wrong.");
      else setDone(data);
    } catch {
      setError("Network error — please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex-1 flex items-center justify-center py-10 sm:py-14 px-4 sm:px-5 overflow-hidden">
      <div className="landing-orb w-[380px] h-[380px] -top-48 -left-28" style={{ background: "var(--accent)" }} aria-hidden />
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/cortex-logo-sm.png" alt="CORTEX 5+" width={44} height={44} className="w-11 h-11 rounded-xl mb-3" />
          <h1 className="text-2xl font-semibold" style={{ color: "var(--text)" }}>Forgot your password?</h1>
          <p className="text-sm mt-1.5 text-center" style={{ color: "var(--text-2)" }}>
            Enter your email and we will generate a single-use reset link, valid for one hour.
          </p>
        </div>

        <form onSubmit={onSubmit} className="card p-6 space-y-4">
          {error && (
            <div className="rounded-lg px-3 py-2.5 text-sm" style={{ background: "var(--danger-soft)", color: "var(--danger)" }} role="alert">
              {error}
            </div>
          )}
          {done ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm" style={{ color: "var(--ok)" }}>
                <MailCheck size={16} /> If that email has an account, a reset link was generated.
              </div>
              {done.resetUrl && (
                <div className="rounded-lg p-3 text-xs space-y-2" style={{ background: "var(--warning-soft)", color: "var(--warning)" }}>
                  <p>
                    <strong>Developer delivery mode:</strong> no email service is configured in this environment, so the link is shown here
                    instead of being emailed. In production, connect an email provider in <code>/api/auth/forgot-password</code>.
                  </p>
                  <div className="flex items-center gap-2">
                    <a href={done.resetUrl} className="underline break-all" style={{ color: "var(--accent)" }}>{done.resetUrl}</a>
                    <button type="button" className="btn btn-ghost p-1" onClick={() => navigator.clipboard?.writeText(done.resetUrl!)} aria-label="Copy reset link">
                      <Copy size={13} />
                    </button>
                  </div>
                  <p>The link is single-use and expires in 60 minutes. All sessions are signed out after a successful reset.</p>
                </div>
              )}
              <Link href="/login" className="btn btn-secondary w-full">Back to sign in</Link>
            </div>
          ) : (
            <>
              <label className="block">
                <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>Email address</span>
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
              </label>
              <button className="btn btn-primary w-full py-2.5" disabled={loading}>
                {loading && <Loader2 size={16} className="animate-spin" />} Generate reset link
              </button>
              <div className="text-sm text-center" style={{ color: "var(--text-2)" }}>
                <Link href="/login" className="hover:underline" style={{ color: "var(--accent)" }}>Back to sign in</Link>
              </div>
            </>
          )}
        </form>
      </div>
    </main>
  );
}
