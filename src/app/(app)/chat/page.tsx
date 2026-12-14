import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ConversationView } from "@/components/ConversationView";

export const dynamic = "force-dynamic";

export default async function NewChatPage({
  searchParams,
}: {
  searchParams: Promise<{ assistant?: string }>;
}) {
  const { assistant: assistantId } = await searchParams;
  const user = await getSessionUser();
  const row = user && assistantId
    ? await prisma.assistant.findFirst({
        where: { id: assistantId, OR: [{ userId: user.id }, { isPublic: true }] },
        select: { id: true, name: true, emoji: true, model: true, effort: true, webSearch: true, starters: true },
      })
    : null;

  let starters: string[] = [];
  if (row?.starters) {
    try {
      const parsed = JSON.parse(row.starters) as unknown;
      if (Array.isArray(parsed)) starters = parsed.filter((s): s is string => typeof s === "string");
    } catch {
      starters = [];
    }
  }
  const assistant = row ? { ...row, starters } : null;

  return (
    <ConversationView
      key={assistant?.id ?? "default"}
      mode="normal"
      conversation={null}
      initialMessages={[]}
      assistant={assistant}
    />
  );
}
