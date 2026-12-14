import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { AuthForm } from "@/components/AuthForm";

export const dynamic = "force-dynamic";

function safeNext(raw?: string | string[]): string | undefined {
  const val = Array.isArray(raw) ? raw[0] : raw;
  return val && val.startsWith("/") && !val.startsWith("//") ? val : undefined;
}

export default async function RegisterPage({ searchParams }: { searchParams?: Promise<{ next?: string | string[] }> }) {
  const sp = searchParams ? await searchParams : {};
  const nextPath = safeNext(sp?.next);
  const user = await getSessionUser();
  if (user) redirect(nextPath ?? "/chat");
  return (
    <main className="relative flex-1 flex items-center justify-center py-8 sm:py-14 px-4 sm:px-5 overflow-hidden">
      <div className="landing-orb w-[420px] h-[420px] -top-52 -right-32" style={{ background: "var(--accent)" }} aria-hidden />
      <div className="landing-orb w-[360px] h-[360px] -bottom-48 -left-24" style={{ background: "var(--accent-2)" }} aria-hidden />
      <AuthForm mode="register" nextPath={nextPath} />
    </main>
  );
}
