import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ConversationView } from "@/components/ConversationView";

export const dynamic = "force-dynamic";

export default async function ChatDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: user.id },
    include: {
      project: true,
      assistant: { select: { id: true, name: true, emoji: true, model: true, effort: true, webSearch: true, starters: true } },
    },
  });
  if (!conversation) redirect("/chat");

  const latest = await prisma.conversationMessage.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      attachments: { select: { id: true, fileName: true, kind: true, mimeType: true, size: true, status: true } },
      sources: { orderBy: { rank: "asc" } },
      feedback: { select: { value: true } },
    },
  });
  const messages = latest.reverse();
  const nextCursor = latest.length === 100 ? latest[0]?.id ?? null : null;

  let assistantStarters: string[] = [];
  if (conversation.assistant?.starters) {
    try {
      const parsed = JSON.parse(conversation.assistant.starters) as unknown;
      if (Array.isArray(parsed)) assistantStarters = parsed.filter((s): s is string => typeof s === "string");
    } catch {
      assistantStarters = [];
    }
  }
  const assistant = conversation.assistant
    ? { ...conversation.assistant, starters: assistantStarters }
    : null;

  return (
    <ConversationView
      mode="normal"
      conversation={{ id: conversation.id, title: conversation.title, model: conversation.model, effort: conversation.effort, projectId: conversation.projectId }}
      projectName={conversation.project?.name ?? null}
      assistant={assistant}
      initialNextCursor={nextCursor}
      initialMessages={messages.map((m) => ({
        id: m.id,
        role: m.role as "user" | "assistant",
        content: m.content,
        thinking: m.thinking,
        model: m.model,
        stopped: m.stopped,
        error: m.error,
        meta: m.meta ? JSON.parse(m.meta) : null,
        attachments: m.attachments,
        sources: m.sources.map((s) => ({ url: s.url, title: s.title, hostName: s.hostName, date: s.date ?? undefined, snippet: s.snippet })),
        feedback: m.feedback?.value ?? null,
        createdAt: m.createdAt.toISOString(),
      }))}
    />
  );
}
