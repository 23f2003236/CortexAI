import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function LandingHeader() {
  return (
    <header
      className="sticky top-0 z-40 border-b backdrop-blur-xl"
      style={{
        background: "color-mix(in srgb, var(--bg) 82%, transparent)",
        borderColor: "var(--border)",
      }}
    >
      <div className="mx-auto max-w-6xl px-5 sm:px-6 h-14 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 shrink-0" aria-label="CORTEX 5+ home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/cortex-logo-sm.png" alt="" width={28} height={28} className="w-7 h-7 rounded-lg" />
          <span className="font-semibold tracking-tight text-sm sm:text-base" style={{ color: "var(--text)" }}>
            CORTEX <span style={{ color: "var(--accent)" }}>5+</span>
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-1 text-xs sm:text-[13px]" style={{ color: "var(--text-2)" }}>
          <a href="#showcase" className="px-3 py-1.5 rounded-lg hover:bg-[var(--surface-2)] transition-colors">Workspace</a>
          <a href="#features" className="px-3 py-1.5 rounded-lg hover:bg-[var(--surface-2)] transition-colors">Features</a>
          <a href="#models" className="px-3 py-1.5 rounded-lg hover:bg-[var(--surface-2)] transition-colors">Models</a>
          <a href="#security" className="px-3 py-1.5 rounded-lg hover:bg-[var(--surface-2)] transition-colors">Security</a>
          <a href="#faq" className="px-3 py-1.5 rounded-lg hover:bg-[var(--surface-2)] transition-colors">FAQ</a>
        </nav>

        <nav className="flex items-center gap-2 shrink-0">
          <Link href="/login" className="btn btn-ghost text-xs sm:text-sm hidden sm:inline-flex">Sign in</Link>
          <Link href="/register" className="btn btn-primary text-xs sm:text-sm">
            Get Started <ArrowRight size={14} className="hidden sm:inline" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
