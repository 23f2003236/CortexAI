"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Eye, EyeOff, Sparkles, ShieldCheck, Globe2 } from "lucide-react";

type Mode = "login" | "register";

const highlights = [
  { icon: Sparkles, text: "Real streamed answers and interactive artifacts" },
  { icon: Globe2, text: "Live web research with numbered citations" },
  { icon: ShieldCheck, text: "Private files, projects and incognito mode" },
];

function safeNextPath(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  return trimmed;
}

export function AuthForm({ mode, nextPath }: { mode: Mode; nextPath?: string | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (mode === "register" && (name.trim().length < 2 || name.trim().length > 80)) e.name = "Name must be 2-80 characters.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) e.email = "Enter a valid email address.";
    if (mode === "register") {
      if (password.length < 8) e.password = "Password must be at least 8 characters.";
      else if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) e.password = "Include letters and numbers.";
      if (confirmPassword !== password) e.confirmPassword = "Passwords do not match.";
    } else if (!password) {
      e.password = "Password is required.";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    setFormError("");
    if (!validate()) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "register" ? { name: name.trim(), email: email.trim(), password, confirmPassword } : { email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) setErrors(data.errors);
        else setFormError(data.error ?? "Something went wrong. Please try again.");
        return;
      }
      router.replace(safeNextPath(nextPath) ?? "/chat");
      router.refresh();
    } catch {
      setFormError("Network error — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-4xl">
      <div className="card overflow-hidden grid lg:grid-cols-[1.05fr_1fr] shadow-lg" style={{ boxShadow: "var(--shadow-lg)" }}>
        {/* marketing panel */}
        <div
          className="hidden lg:flex flex-col justify-between p-8 relative overflow-hidden"
          style={{ background: "linear-gradient(150deg, var(--accent) 0%, var(--accent-strong) 100%)" }}
        >
          <div className="absolute -top-16 -right-16 w-64 h-64 rounded-full bg-white/10 blur-2xl" aria-hidden />
          <div className="absolute -bottom-20 -left-12 w-56 h-56 rounded-full bg-black/10 blur-2xl" aria-hidden />
          <div className="relative">
            <div className="flex items-center gap-2 mb-10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/cortex-logo-sm.png" alt="" width={32} height={32} className="w-8 h-8 rounded-lg" />
              <span className="font-semibold tracking-tight text-white">CORTEX 5+</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-white leading-snug mb-3">
              {mode === "login" ? "Welcome back to your workspace." : "One workspace for thinking and building."}
            </h2>
            <p className="text-sm text-white/75 leading-relaxed mb-8">
              Conversations, research, projects, documents and artifacts — connected, private and ready when you are.
            </p>
            <ul className="space-y-3">
              {highlights.map((h) => (
                <li key={h.text} className="flex items-start gap-2.5 text-sm text-white/85">
                  <h.icon size={15} className="mt-0.5 shrink-0 text-white/70" /> {h.text}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative mt-10 rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-xs text-white/80">
            “The answer I needed, with sources I could actually check — and the dashboard built beside it.”
          </div>
        </div>

        {/* form panel */}
        <div className="p-6 sm:p-8">
          <div className="lg:hidden flex flex-col items-center mb-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/cortex-logo-sm.png" alt="CORTEX 5+" width={44} height={44} className="w-11 h-11 rounded-xl mb-3" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight" style={{ color: "var(--text)" }}>
            {mode === "login" ? "Welcome back" : "Create your account"}
          </h1>
          <p className="text-sm mt-1.5 mb-6" style={{ color: "var(--text-2)" }}>
            {mode === "login" ? "Sign in to open your CORTEX workspace." : "Start thinking, researching and building with CORTEX 5+."}
          </p>

          <form onSubmit={onSubmit} noValidate className="space-y-4">
            {formError && (
              <div className="rounded-lg px-3 py-2.5 text-sm" style={{ background: "var(--danger-soft)", color: "var(--danger)" }} role="alert">
                {formError}
              </div>
            )}
            {mode === "register" && (
              <Field label="Full name" error={errors.name}>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" autoComplete="name" required />
              </Field>
            )}
            <Field label="Email address" error={errors.email}>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
            </Field>
            <Field label="Password" error={errors.password}>
              <div className="relative">
                <input
                  className="input pr-11"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "register" ? "At least 8 characters with letters and numbers" : "Your password"}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md"
                  style={{ color: "var(--text-3)" }}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>
            {mode === "register" && (
              <Field label="Confirm password" error={errors.confirmPassword}>
                <input className="input" type={showPassword ? "text" : "password"} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Repeat your password" autoComplete="new-password" required />
              </Field>
            )}

            <button className="btn btn-primary w-full py-2.5" disabled={loading}>
              {loading && <Loader2 size={16} className="animate-spin" />}
              {mode === "login" ? "Sign In" : "Create Account"}
            </button>

            <div className="text-sm text-center pt-1" style={{ color: "var(--text-2)" }}>
              {mode === "login" ? (
                <>
                  New to CORTEX? <Link href={safeNextPath(nextPath) ? `/register?next=${encodeURIComponent(safeNextPath(nextPath)!)}` : "/register"} className="hover:underline" style={{ color: "var(--accent)" }}>Create an account</Link>
                  <span className="mx-1.5">·</span>
                  <Link href="/forgot-password" className="hover:underline" style={{ color: "var(--accent)" }}>Forgot password?</Link>
                </>
              ) : (
                <>
                  Already have an account? <Link href={safeNextPath(nextPath) ? `/login?next=${encodeURIComponent(safeNextPath(nextPath)!)}` : "/login"} className="hover:underline" style={{ color: "var(--accent)" }}>Sign in</Link>
                </>
              )}
            </div>
          </form>
        </div>
      </div>

      <p className="text-center text-xs mt-6" style={{ color: "var(--text-3)" }}>
        <Link href="/" className="hover:underline">← Back to the CORTEX home page</Link>
      </p>
    </div>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>{label}</span>
      {children}
      {error && <span className="block text-xs mt-1.5" style={{ color: "var(--danger)" }}>{error}</span>}
    </label>
  );
}
