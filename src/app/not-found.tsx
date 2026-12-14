import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <main className="relative flex-1 min-h-screen flex items-center justify-center px-5 overflow-hidden" style={{ background: "var(--bg)" }}>
      <div className="landing-orb w-[420px] h-[420px] -top-52 -left-32" style={{ background: "var(--accent)" }} aria-hidden />
      <div className="landing-orb w-[340px] h-[340px] -bottom-40 -right-24" style={{ background: "var(--accent-2)" }} aria-hidden />
      <div className="relative text-center max-w-md">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/cortex-logo-sm.png" alt="CORTEX 5+" width={48} height={48} className="w-12 h-12 rounded-xl mx-auto mb-5" />
        <div className="text-6xl font-semibold tracking-tight mb-3 text-gradient">404</div>
        <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text)" }}>This page does not exist</h1>
        <p className="text-sm mb-7" style={{ color: "var(--text-2)" }}>
          The link may be broken, or the page may have moved. Your workspace is still right where you left it.
        </p>
        <div className="flex items-center justify-center gap-2.5 flex-wrap">
          <Link href="/" className="btn btn-primary"><ArrowLeft size={15} /> Back home</Link>
          <Link href="/chat" className="btn btn-secondary">Open workspace</Link>
        </div>
      </div>
    </main>
  );
}
