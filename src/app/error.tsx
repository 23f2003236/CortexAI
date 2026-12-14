"use client";

import { useEffect } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex-1 min-h-screen flex items-center justify-center px-5" style={{ background: "var(--bg)" }}>
      <div className="card p-7 max-w-md w-full text-center">
        <div className="w-11 h-11 rounded-xl mx-auto flex items-center justify-center mb-4" style={{ background: "var(--danger-soft)" }}>
          <AlertTriangle size={22} style={{ color: "var(--danger)" }} />
        </div>
        <h1 className="text-lg font-semibold mb-2" style={{ color: "var(--text)" }}>Something went wrong</h1>
        <p className="text-sm mb-6" style={{ color: "var(--text-2)" }}>
          The page hit an unexpected error. Your saved conversations and files are safe.
        </p>
        <button onClick={reset} className="btn btn-primary">
          <RefreshCw size={15} /> Try again
        </button>
      </div>
    </main>
  );
}
