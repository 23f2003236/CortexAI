import { ConversationView } from "@/components/ConversationView";

export const dynamic = "force-dynamic";

export default function IncognitoPage() {
  return <ConversationView mode="incognito" conversation={null} initialMessages={[]} />;
}
