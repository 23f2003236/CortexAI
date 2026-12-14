"use client";

import { createContext, useCallback, useContext, useState, useRef } from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";

type ToastKind = "success" | "error" | "info";
interface ToastItem { id: number; kind: ToastKind; message: string }

const ToastCtx = createContext<{ toast: (message: string, kind?: ToastKind) => void }>({ toast: () => {} });

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(1);

  const toast = useCallback((message: string, kind: ToastKind = "info") => {
    const id = idRef.current++;
    setItems((prev) => [...prev.slice(-4), { id, kind, message }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), kind === "error" ? 6500 : 4200);
  }, []);

  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-[100] flex flex-col gap-2 w-auto sm:w-full max-w-sm sm:max-w-sm ml-auto" role="status" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className="fade-in card flex items-start gap-2.5 px-3.5 py-3 shadow-md text-sm"
            style={{ background: "var(--surface)" }}
          >
            {t.kind === "success" && <CheckCircle2 size={17} className="mt-0.5 shrink-0" style={{ color: "var(--ok)" }} />}
            {t.kind === "error" && <AlertTriangle size={17} className="mt-0.5 shrink-0" style={{ color: "var(--danger)" }} />}
            {t.kind === "info" && <Info size={17} className="mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />}
            <span className="flex-1" style={{ color: "var(--text)" }}>{t.message}</span>
            <button
              className="btn-ghost p-1 rounded"
              aria-label="Dismiss"
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
