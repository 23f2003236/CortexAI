"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  customInstructions: string | null;
  memoryEnabled: boolean;
  appearance: string;
}

interface WorkspaceCtx {
  user: SessionUser;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (v: boolean) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (v: boolean) => void;
  incognito: boolean;
  setIncognito: (v: boolean) => void;
  refreshUser: () => Promise<void>;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
}

const Ctx = createContext<WorkspaceCtx | null>(null);

export function useWorkspace(): WorkspaceCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useWorkspace must be used within WorkspaceProvider");
  return ctx;
}

export function WorkspaceProvider({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [incognito, setIncognitoState] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [current, setCurrent] = useState(user);

  // The desktop sidebar is a hover-expand rail: it rests collapsed and opens
  // while the pointer is over it, so no persisted "expanded" state is needed.
  const setSidebarCollapsed = useCallback((v: boolean) => setSidebarCollapsedState(v), []);

  const toggleSidebar = useCallback(() => setSidebarCollapsed(!sidebarCollapsed), [sidebarCollapsed, setSidebarCollapsed]);

  const setIncognito = useCallback((v: boolean) => setIncognitoState(v), []);

  const refreshUser = useCallback(async () => {
    const res = await fetch("/api/auth/me");
    if (res.ok) {
      const data = await res.json();
      if (data.user) setCurrent(data.user);
    }
  }, []);

  // Sync server appearance preference (defaulting to 'midnight') onto <html> and localStorage.
  useEffect(() => {
    const pref = current.appearance || "midnight";
    localStorage.setItem("cortex-appearance", pref);
    const osDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = pref === "midnight" || pref === "dark" || (pref === "system" && osDark);
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.classList.toggle("midnight", pref === "midnight");
  }, [current.appearance]);

  // Ctrl/Cmd+K global shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <Ctx.Provider
      value={{
        user: current,
        sidebarCollapsed,
        toggleSidebar,
        setSidebarCollapsed,
        mobileNavOpen,
        setMobileNavOpen,
        incognito,
        setIncognito,
        refreshUser,
        paletteOpen,
        setPaletteOpen,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
