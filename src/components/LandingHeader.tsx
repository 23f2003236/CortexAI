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
          <a
            href="https://github.com/23f2003236/CortexAI"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-ghost text-xs sm:text-sm inline-flex items-center gap-1.5"
            aria-label="CORTEX 5+ GitHub repository"
            title="View source on GitHub"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
              <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
            </svg>
            <span className="hidden sm:inline">GitHub</span>
          </a>
          <Link href="/login" className="btn btn-ghost text-xs sm:text-sm hidden sm:inline-flex">Sign in</Link>
          <Link href="/register" className="btn btn-primary text-xs sm:text-sm">
            Get Started <ArrowRight size={14} className="hidden sm:inline" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
