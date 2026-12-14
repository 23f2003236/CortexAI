"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GitFork, Loader2 } from "lucide-react";

export function ShareCloneButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function clone() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/conversations/clone-share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (res.status === 401) {
        router.push(`/login?next=${encodeURIComponent(`/c/${token}`)}`);
        return;
      }
      const data = await res.json();
      if (res.ok && data.conversationId) {
        router.push(`/chat/${data.conversationId}`);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={clone}
      disabled={busy}
      className="btn btn-primary text-xs shrink-0"
    >
      {busy ? <Loader2 size={13} className="animate-spin" /> : <GitFork size={13} />}
      Continue in CORTEX
    </button>
  );
}
