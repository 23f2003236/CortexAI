"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ghost, Menu, Plus, Search } from "lucide-react";
import { useWorkspace } from "./WorkspaceProvider";

/** Compact mobile header. The desktop layout uses the hover-expand sidebar. */
export function MobileTopbar() {
  const { setMobileNavOpen, setPaletteOpen } = useWorkspace();
  const pathname = usePathname();
  const incognito = pathname === "/incognito";

  return (
    <div
      className="lg:hidden h-12 shrink-0 flex items-center gap-1 px-2 border-b"
      style={{
        background: incognito ? "#121110" : "color-mix(in srgb, var(--bg) 88%, transparent)",
        borderColor: incognito ? "#2c2c2c" : "var(--border)",
      }}
    >
      <button
        type="button"
        onClick={() => setMobileNavOpen(true)}
        className="p-2 rounded-lg hover:bg-[var(--surface-2)]"
        style={{ color: incognito ? "#d6d3cd" : "var(--text-2)" }}
        aria-label="Open navigation"
      >
        <Menu size={19} />
      </button>
      <Link href="/chat" className="flex items-center gap-2 min-w-0" aria-label="CORTEX 5+">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/cortex-logo-sm.png" alt="" width={26} height={26} className="w-[26px] h-[26px] rounded-md shrink-0" />
        <span className="font-semibold text-sm tracking-tight" style={{ color: incognito ? "#d6d3cd" : "var(--text)" }}>
          CORTEX <span style={{ color: incognito ? "#8b7cff" : "var(--accent)" }}>5+</span>
        </span>
      </Link>
      <div className="flex-1" />
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="p-2 rounded-lg hover:bg-[var(--surface-2)]"
        style={{ color: incognito ? "#d6d3cd" : "var(--text-2)" }}
        aria-label="Search workspace"
      >
        <Search size={17} />
      </button>
      <Link
        href={incognito ? "/chat" : "/incognito"}
        className="p-2 rounded-lg hover:bg-[var(--surface-2)]"
        style={{ color: incognito ? "#d6d3cd" : "var(--text-2)" }}
        aria-label={incognito ? "Exit incognito" : "Incognito chat"}
        title={incognito ? "Exit incognito" : "Incognito chat"}
      >
        <Ghost size={18} />
      </Link>
      <Link
        href="/chat"
        className="p-2 rounded-lg hover:bg-[var(--surface-2)]"
        style={{ color: incognito ? "#d6d3cd" : "var(--text-2)" }}
        aria-label="New chat"
      >
        <Plus size={18} />
      </Link>
    </div>
  );
}
