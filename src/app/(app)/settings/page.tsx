"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, UserRound, Palette, Brain, ShieldCheck, BarChart3, Download, Trash2, Plus, Save, Pencil, Check, KeyRound } from "lucide-react";
import { useWorkspace } from "@/components/WorkspaceProvider";
import { useToast } from "@/components/Toast";
import { THEMES, UI_FONTS, CHAT_FONTS, applyThemeToDom, applyFontsToDom } from "@/lib/appearance";

type Tab = "profile" | "appearance" | "memory" | "privacy" | "usage";

const SETTINGS_TABS: Tab[] = ["profile", "appearance", "memory", "privacy", "usage"];

function SettingsInner({ initialTab }: { initialTab: Tab }) {
  const { user, refreshUser } = useWorkspace();
  const { toast } = useToast();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(initialTab);

  const [name, setName] = useState(user.name);
  const [instructions, setInstructions] = useState(user.customInstructions ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  // memory
  const [memories, setMemories] = useState<Array<{ id: string; content: string; updatedAt: string }>>([]);
  const [newMemory, setNewMemory] = useState("");
  const [editingMemory, setEditingMemory] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  // usage
  const [usage, setUsage] = useState<Record<string, unknown> | null>(null);

  // appearance
  const [appearance, setAppearance] = useState(user.appearance || "midnight");
  const [uiFont, setUiFont] = useState(() => (typeof window !== "undefined" ? localStorage.getItem("cortex-ui-font") || "sans" : "sans"));
  const [chatFont, setChatFont] = useState(() => (typeof window !== "undefined" ? localStorage.getItem("cortex-chat-font") || "sans" : "sans"));

  // security
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);

  const loadMemories = useCallback(() => {
    fetch("/api/memory").then((r) => r.json()).then((d) => setMemories(d.memories ?? []));
  }, []);

  useEffect(() => {
    if (tab === "memory") loadMemories();
    if (tab === "usage") fetch("/api/settings/usage").then((r) => r.json()).then(setUsage);
  }, [tab, loadMemories]);

  // A chat tab can save a memory automatically; refresh this list if it is open.
  useEffect(() => {
    const onMemorySaved = () => {
      if (tab === "memory") loadMemories();
    };
    window.addEventListener("cortex:memories-updated", onMemorySaved);
    return () => window.removeEventListener("cortex:memories-updated", onMemorySaved);
  }, [tab, loadMemories]);

  async function saveProfile(patch: Record<string, unknown>, message: string) {
    setSavingProfile(true);
    try {
      const res = await fetch("/api/auth/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      toast(message, "success");
      await refreshUser();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSavingProfile(false);
    }
  }

  function applyAppearance(value: string) {
    setAppearance(value);
    applyThemeToDom(value);
    saveProfile({ appearance: value }, "Appearance saved");
  }

  function applyUiFont(value: string) {
    setUiFont(value);
    applyFontsToDom(value, chatFont);
    toast("Interface font updated", "success");
  }

  function applyChatFont(value: string) {
    setChatFont(value);
    applyFontsToDom(uiFont, value);
    toast("Response font updated", "success");
  }

  async function addMemory() {
    if (!newMemory.trim()) return;
    const res = await fetch("/api/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: newMemory.trim() }) });
    if (res.ok) {
      setNewMemory("");
      loadMemories();
      toast("Memory saved", "success");
    } else toast((await res.json()).error ?? "Failed", "error");
  }

  async function updateMemory(id: string) {
    const res = await fetch(`/api/memory/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: editValue.trim() }) });
    if (res.ok) {
      setEditingMemory(null);
      loadMemories();
      toast("Memory updated", "success");
    } else toast("Update failed", "error");
  }

  async function deleteMemory(id: string) {
    const res = await fetch(`/api/memory/${id}`, { method: "DELETE" });
    if (res.ok) {
      loadMemories();
      toast("Memory deleted", "success");
    }
  }

  async function clearMemories() {
    if (!confirm("Delete every saved memory?")) return;
    const res = await fetch("/api/memory", { method: "DELETE" });
    if (res.ok) {
      loadMemories();
      toast("All memories cleared", "success");
    }
  }

  async function changePassword() {
    setChangingPassword(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        const first = data.errors ? Object.values(data.errors)[0] : data.error;
        throw new Error(String(first ?? "Could not change password"));
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast("Password changed — sign in again with your new password", "success");
      router.replace("/login");
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not change password", "error");
    } finally {
      setChangingPassword(false);
    }
  }

  async function exportData() {
    const res = await fetch("/api/auth/export");
    if (!res.ok) {
      toast("Export failed", "error");
      return;
    }
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `cortex-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Export downloaded", "success");
  }

  async function deleteAccount() {
    const password = prompt("Enter your password to permanently delete your account and all data:");
    if (!password) return;
    const res = await fetch("/api/auth/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    const data = await res.json();
    if (!res.ok) {
      toast(data.errors?.password ?? data.error ?? "Deletion failed", "error");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  const tabs = [
    { id: "profile", label: "Profile", icon: UserRound },
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "memory", label: "Memory", icon: Brain },
    { id: "usage", label: "Usage", icon: BarChart3 },
    { id: "privacy", label: "Privacy", icon: ShieldCheck },
  ] as const;

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="page-container py-6 sm:py-8 max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight mb-1" style={{ color: "var(--text)" }}>Settings</h1>
        <p className="text-sm mb-5" style={{ color: "var(--text-2)" }}>Manage your profile, appearance, memory, privacy and usage.</p>
        <div className="flex flex-wrap gap-1.5 mb-6">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className="btn text-[11px] sm:text-xs shrink-0"
              style={{ background: tab === t.id ? "var(--accent-soft)" : "var(--surface)", color: tab === t.id ? "var(--accent)" : "var(--text-2)", border: "1px solid var(--border)" }}
            >
              <t.icon size={13} /> {t.label}
            </button>
          ))}
        </div>

        {tab === "profile" && (
          <div className="card p-5 space-y-4">
            <label className="block">
              <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>Display name</span>
              <div className="flex gap-2">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                <button className="btn btn-primary" disabled={savingProfile || name.trim() === user.name} onClick={() => saveProfile({ name: name.trim() }, "Profile saved")}>
                  <Save size={14} />
                </button>
              </div>
            </label>
            <label className="block">
              <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>Email</span>
              <input className="input" value={user.email} disabled />
            </label>
            <label className="block">
              <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>
                Custom instructions <span className="font-normal" style={{ color: "var(--text-3)" }}>— applied to every new conversation</span>
              </span>
              <textarea
                className="input min-h-[100px]"
                placeholder="e.g. I'm a backend engineer; prefer Python examples; be concise; use British English."
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
              <button className="btn btn-primary mt-2" disabled={savingProfile} onClick={() => saveProfile({ customInstructions: instructions }, "Custom instructions saved")}>
                <Save size={14} /> Save instructions
              </button>
            </label>

            <div className="border-t pt-4 space-y-3" style={{ borderColor: "var(--border)" }}>
              <div className="flex items-center gap-2">
                <KeyRound size={15} style={{ color: "var(--accent)" }} />
                <span className="text-sm font-medium" style={{ color: "var(--text)" }}>Change password</span>
              </div>
              <p className="text-xs" style={{ color: "var(--text-3)" }}>
                Changing your password signs out every session, including this one.
              </p>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  placeholder="New password (8+ chars, letters + numbers)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Confirm new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <button
                className="btn btn-secondary text-xs"
                disabled={changingPassword || !currentPassword || !newPassword || !confirmPassword}
                onClick={changePassword}
              >
                {changingPassword ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />} Update password
              </button>
            </div>
          </div>
        )}

        {tab === "appearance" && (
          <div className="space-y-4">
            <div className="card p-5 space-y-4">
              <div>
                <div className="text-sm font-medium mb-1" style={{ color: "var(--text)" }}>Theme ({THEMES.length - 1} themes + System)</div>
                <p className="text-xs mb-3" style={{ color: "var(--text-3)" }}>
                  Choose your workspace palette and ambient particle mood. Midnight Snowfall is enabled by default.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {THEMES.map((o) => {
                    const active = appearance === o.id;
                    return (
                      <button
                        key={o.id}
                        onClick={() => applyAppearance(o.id)}
                        className="flex flex-col items-start gap-1.5 rounded-xl p-3 text-left transition-all"
                        style={{
                          background: active ? "var(--accent-soft)" : "var(--surface-2)",
                          color: active ? "var(--text)" : "var(--text-2)",
                          border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                        }}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span className="w-4 h-4 rounded-full border shrink-0" style={{ background: o.dot, borderColor: "var(--border-strong)" }} />
                          <div className="flex items-center gap-1">
                            {o.particleLabel && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: "var(--surface)", color: "var(--text-3)" }}>
                                {o.particleLabel}
                              </span>
                            )}
                            {active && <Check size={13} style={{ color: "var(--accent)" }} />}
                          </div>
                        </div>
                        <div className="text-xs font-medium mt-0.5">{o.label}</div>
                        <div className="text-[10.5px] leading-snug" style={{ color: "var(--text-3)" }}>{o.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="card p-5 space-y-5">
              <div>
                <div className="text-sm font-medium mb-1" style={{ color: "var(--text)" }}>Interface font</div>
                <p className="text-xs mb-3" style={{ color: "var(--text-3)" }}>Controls navigation, buttons, and workspace UI chrome.</p>
                <div className="grid sm:grid-cols-3 gap-2.5">
                  {UI_FONTS.map((f) => {
                    const active = uiFont === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => applyUiFont(f.id)}
                        className="rounded-xl p-3 text-left transition-all"
                        style={{
                          background: active ? "var(--accent-soft)" : "var(--surface-2)",
                          border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                          color: "var(--text)",
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">{f.label}</span>
                          {active && <Check size={13} style={{ color: "var(--accent)" }} />}
                        </div>
                        <div className="text-[11px] mt-1" style={{ color: "var(--text-3)" }}>{f.sample}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--border)" }}>
                <div className="text-sm font-medium mb-1" style={{ color: "var(--text)" }}>Response font</div>
                <p className="text-xs mb-3" style={{ color: "var(--text-3)" }}>Typography used for CORTEX answers and Markdown artifacts.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {CHAT_FONTS.map((f) => {
                    const active = chatFont === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => applyChatFont(f.id)}
                        className="rounded-xl p-3 text-left transition-all"
                        style={{
                          background: active ? "var(--accent-soft)" : "var(--surface-2)",
                          border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                          color: "var(--text)",
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">{f.label}</span>
                          {active && <Check size={13} style={{ color: "var(--accent)" }} />}
                        </div>
                        <div className="text-[11px] mt-1" style={{ color: "var(--text-3)" }}>{f.sample}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="text-xs" style={{ color: "var(--text-3)" }}>Preferences apply instantly and persist across sessions.</p>
            </div>
          </div>
        )}

        {tab === "memory" && (
          <div className="card p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium" style={{ color: "var(--text)" }}>Memory {user.memoryEnabled ? "(on)" : "(off)"}</div>
                <p className="text-xs" style={{ color: "var(--text-3)" }}>
                  When enabled, CORTEX uses these notes as context and automatically saves durable facts you mention or ask it to remember. Incognito never uses memory.
                </p>
              </div>
              <button
                onClick={() => saveProfile({ memoryEnabled: !user.memoryEnabled }, user.memoryEnabled ? "Memory disabled" : "Memory enabled")}
                className="btn btn-secondary text-xs shrink-0"
              >
                {user.memoryEnabled ? "Disable" : "Enable"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                className="input"
                placeholder="Add a memory, e.g. “Prefer Python examples”"
                value={newMemory}
                onChange={(e) => setNewMemory(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addMemory()}
              />
              <button onClick={addMemory} className="btn btn-primary" aria-label="Add memory"><Plus size={14} /></button>
            </div>
            <p className="text-[11px] -mt-1" style={{ color: "var(--text-3)" }}>
              Tip: in any normal chat you can also say “Remember that I…” and CORTEX will save it here automatically.
            </p>
            <div className="space-y-2">
              {memories.length === 0 && <p className="text-sm" style={{ color: "var(--text-3)" }}>No memories saved yet.</p>}
              {memories.map((m) => (
                <div key={m.id} className="flex items-center gap-2 rounded-lg border px-3 py-2" style={{ borderColor: "var(--border)" }}>
                  {editingMemory === m.id ? (
                    <>
                      <input className="input py-1 flex-1 min-w-0" value={editValue} onChange={(e) => setEditValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && updateMemory(m.id)} />
                      <button onClick={() => updateMemory(m.id)} className="btn btn-primary text-xs shrink-0" aria-label="Save memory"><Check size={13} /></button>
                    </>
                  ) : (
                    <>
                      <span className="text-sm flex-1 min-w-0 break-words" style={{ color: "var(--text)" }}>{m.content}</span>
                      <button onClick={() => { setEditingMemory(m.id); setEditValue(m.content); }} className="btn-ghost p-1.5 rounded shrink-0" aria-label="Edit memory"><Pencil size={13} /></button>
                      <button onClick={() => deleteMemory(m.id)} className="btn-ghost p-1.5 rounded shrink-0" style={{ color: "var(--danger)" }} aria-label="Delete memory"><Trash2 size={13} /></button>
                    </>
                  )}
                </div>
              ))}
            </div>
            {memories.length > 0 && (
              <button onClick={clearMemories} className="btn btn-danger text-xs"><Trash2 size={13} /> Clear all memories</button>
            )}
          </div>
        )}

        {tab === "usage" && (
          <div className="card p-5">
            {!usage ? (
              <div className="flex justify-center py-8"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { label: "Conversations", value: usage.chats },
                    { label: "Messages", value: usage.messages },
                    { label: "Artifacts", value: usage.artifacts },
                    { label: "Projects", value: usage.projects },
                    { label: "Memories", value: usage.memories },
                    { label: "Files stored", value: usage.fileCount },
                  ].map((s) => (
                    <div key={s.label} className="rounded-lg border p-3.5" style={{ borderColor: "var(--border)" }}>
                      <div className="text-xl font-semibold" style={{ color: "var(--text)" }}>{String(s.value ?? 0)}</div>
                      <div className="text-xs" style={{ color: "var(--text-3)" }}>{s.label}</div>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="text-sm font-medium mb-2" style={{ color: "var(--text)" }}>Storage used</div>
                  <div className="text-sm" style={{ color: "var(--text-2)" }}>
                    {(((usage.storageBytes as number) ?? 0) / 1048576).toFixed(1)} MB across your uploads
                  </div>
                </div>
                <div>
                  <div className="text-sm font-medium mb-2" style={{ color: "var(--text)" }}>Activity by kind</div>
                  <div className="flex flex-wrap gap-1.5">
                    {((usage.usageByKind as Array<{ kind: string; count: number }>) ?? []).map((k) => (
                      <span key={k.kind} className="chip">{k.kind}: {k.count}</span>
                    ))}
                    {((usage.usageByKind as unknown[]) ?? []).length === 0 && <span className="text-sm" style={{ color: "var(--text-3)" }}>No activity recorded yet.</span>}
                  </div>
                </div>
                <div>
                  <div className="text-sm font-medium mb-2" style={{ color: "var(--text)" }}>Token usage by model <span className="font-normal text-xs" style={{ color: "var(--text-3)" }}>(when the provider reports it)</span></div>
                  {((usage.byModel as Array<{ model: string; count: number; tokensIn: number; tokensOut: number }>) ?? []).length === 0 ? (
                    <span className="text-sm" style={{ color: "var(--text-3)" }}>No token data recorded yet.</span>
                  ) : (
                    <div className="space-y-1.5">
                      {((usage.byModel as Array<{ model: string; count: number; tokensIn: number; tokensOut: number }>) ?? []).map((m) => (
                        <div key={m.model} className="text-sm flex justify-between" style={{ color: "var(--text-2)" }}>
                          <span>{m.model}</span>
                          <span>{(m.tokensIn + m.tokensOut).toLocaleString()} tokens · {m.count} requests</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <p className="text-[11px]" style={{ color: "var(--text-3)" }}>
                  These are real counts from your account. CORTEX has no subscription limits to display.
                </p>
              </div>
            )}
          </div>
        )}

        {tab === "privacy" && (
          <div className="card p-5 space-y-5">
            <div>
              <div className="text-sm font-medium mb-1" style={{ color: "var(--text)" }}>Incognito</div>
              <p className="text-xs" style={{ color: "var(--text-2)" }}>
                Incognito conversations are never written to the database or storage; they live only in the open tab and disappear when you
                leave the session. CORTEX cannot control what the model provider retains — that is governed by the provider&apos;s privacy policy and API terms.
              </p>
            </div>
            <div>
              <div className="text-sm font-medium mb-1" style={{ color: "var(--text)" }}>Export your data</div>
              <p className="text-xs mb-2" style={{ color: "var(--text-2)" }}>Download a JSON file with your account, conversations, projects, artifacts and usage history.</p>
              <button onClick={exportData} className="btn btn-secondary text-xs"><Download size={13} /> Download export</button>
            </div>
            <div>
              <div className="text-sm font-medium mb-1" style={{ color: "var(--danger)" }}>Delete account</div>
              <p className="text-xs mb-2" style={{ color: "var(--text-2)" }}>
                Permanently removes your account and every conversation, message, file, project, artifact and memory. This cannot be undone.
              </p>
              <button onClick={deleteAccount} className="btn btn-danger text-xs"><Trash2 size={13} /> Delete my account</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SettingsRoute() {
  const search = useSearchParams();
  const requested = search.get("tab") as Tab | null;
  const initialTab: Tab = requested && SETTINGS_TABS.includes(requested) ? requested : "profile";
  // Remounting on tab changes lets the sidebar deep-link to another tab without
  // a synchronisation effect.
  return <SettingsInner key={initialTab} initialTab={initialTab} />;
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>}>
      <SettingsRoute />
    </Suspense>
  );
}
