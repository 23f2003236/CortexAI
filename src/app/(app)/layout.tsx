import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { WorkspaceProvider } from "@/components/WorkspaceProvider";
import { Sidebar } from "@/components/Sidebar";
import { MobileTopbar } from "@/components/MobileTopbar";
import { CommandPalette } from "@/components/CommandPalette";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <WorkspaceProvider
      user={{
        id: user.id,
        email: user.email,
        name: user.name,
        customInstructions: user.customInstructions,
        memoryEnabled: user.memoryEnabled,
        appearance: user.appearance,
      }}
    >
      <div className="flex h-dvh overflow-clip">
        <Sidebar />
        <div className="flex-1 min-w-0 min-h-0 flex flex-col lg:pl-[58px]">
          <MobileTopbar />
          <main className="flex-1 min-h-0 min-w-0 flex flex-col">{children}</main>
        </div>
      </div>
      <CommandPalette />
    </WorkspaceProvider>
  );
}
