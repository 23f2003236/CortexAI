import { prisma } from "@/lib/db";
import { sha256 } from "@/lib/auth";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/Markdown";

export const dynamic = "force-dynamic";

/** Escape a string for safe interpolation into HTML text/attributes. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function reactSrcDoc(content: string): string {
  // Base64 keeps `</script>` inside the artifact from terminating the loader.
  const sourceB64 = Buffer.from(content, "utf8").toString("base64");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="https://cdn.tailwindcss.com"><\/script><script src="https://unpkg.com/react@18/umd/react.production.min.js"><\/script><script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"><\/script><script src="https://unpkg.com/recharts@2.12.7/umd/Recharts.min.js"><\/script><script src="https://unpkg.com/@babel/standalone/babel.min.js"><\/script></head><body style="margin:0"><div id="root"></div><script id="cortex-source" type="application/x-cortex-source">${sourceB64}</script><script>
(function () {
  var root = document.getElementById('root');
  var bytes = Uint8Array.from(atob(document.getElementById('cortex-source').textContent.trim()), function (c) { return c.charCodeAt(0); });
  var source = new TextDecoder().decode(bytes);
  var tail = \`
try {
  var Comp = typeof App !== 'undefined' ? App : (typeof Component !== 'undefined' ? Component : null);
  if (Comp) ReactDOM.createRoot(root).render(React.createElement(Comp));
} catch (e) { root.innerHTML = '<pre style="padding:16px;color:#b3453e">' + (e && e.message || e) + '</pre>'; }\`;
  try {
    var compiled = Babel.transform(source + tail, { presets: ['react'] }).code;
    new Function(compiled)();
  } catch (e) { root.innerHTML = '<pre style="padding:16px;color:#b3453e">' + (e && e.message || e) + '</pre>'; }
})();
<\/script></body></html>`;
}

/** Public share page: renders ONLY the artifact content. No app data, no cookies of the owner. */
export default async function SharedArtifactPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = await prisma.shareToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { artifact: { include: { versions: { orderBy: { version: "desc" }, take: 1 } } } },
  });

  if (!share || share.revokedAt) notFound();

  const artifact = share.artifact;
  const content = artifact.versions[0]?.content ?? "";

  let srcDoc: string | null = null;
  const isMarkdown = artifact.type === "markdown";
  if (artifact.type === "html") {
    srcDoc = content;
  } else if (artifact.type === "svg") {
    srcDoc = `<!DOCTYPE html><html><body style="display:grid;place-items:center;min-height:100vh;margin:0">${content}</body></html>`;
  } else if (artifact.type === "react") {
    srcDoc = reactSrcDoc(content);
  } else if (!isMarkdown) {
    srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.6;color:#222}pre{background:#f5f4f0;padding:14px;border-radius:8px;overflow:auto}code{font-family:ui-monospace,monospace}</style></head><body><pre><code>${escapeHtml(content)}</code></pre></body></html>`;
  }

  return (
    <main className="h-dvh flex flex-col" style={{ background: "var(--surface-2)" }}>
      <header className="border-b px-4 sm:px-5 h-14 flex items-center justify-between gap-3 shrink-0" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="min-w-0">
          <div className="font-semibold text-sm truncate" style={{ color: "var(--text)" }}>{artifact.title}</div>
          <div className="text-[11px] truncate" style={{ color: "var(--text-3)" }}>Shared from CORTEX 5+ · {artifact.type} · read-only sandboxed view</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="chip text-[10px] hidden sm:inline-flex">read-only</span>
          <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: "var(--accent)" }}>
            <span className="text-white text-xs font-bold">C</span>
          </div>
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-auto">
        {isMarkdown ? (
          <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8">
            <Markdown content={content} />
          </div>
        ) : (
          <iframe title={artifact.title} className="w-full h-full border-0" sandbox="allow-scripts allow-modals allow-popups" srcDoc={srcDoc ?? ""} />
        )}
      </div>
    </main>
  );
}
