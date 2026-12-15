"use client";

import { memo, useEffect, useId, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { Copy, Check } from "lucide-react";

/**
 * Shared Markdown renderer: GFM tables, syntax-highlighted code with copy
 * buttons, KaTeX math, live mermaid diagrams, and numbered citations that
 * link to the sources retrieved for that message.
 */

function CodeBlock({ children, className }: { children?: React.ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLPreElement>(null);
  const code = extractText(children);

  function copy() {
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  }

  return (
    <div className="relative group/code">
      <pre ref={ref} className={className}>
        {children}
      </pre>
      <button
        onClick={copy}
        className="absolute top-2 right-2 btn-ghost p-1.5 rounded-md opacity-0 group-hover/code:opacity-100 transition-opacity"
        style={{ background: "var(--surface)" }}
        aria-label="Copy code"
      >
        {copied ? <Check size={14} style={{ color: "var(--ok)" }} /> : <Copy size={14} />}
      </button>
    </div>
  );
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node && typeof node === "object" && "props" in node) {
    return extractText((node as { props: { children?: React.ReactNode } }).props?.children);
  }
  return "";
}

function Mermaid({ code }: { code: string }) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const rawId = useId();
  const idRef = useRef(`mmd-${rawId.replace(/[:]/g, "")}`);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({ startOnLoad: false, theme: document.documentElement.classList.contains("dark") ? "dark" : "neutral", securityLevel: "strict" });
        const { svg } = await mermaid.render(idRef.current, code);
        if (alive) setSvg(svg);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "Diagram failed to render");
      }
    })();
    return () => {
      alive = false;
    };
  }, [code]);

  if (error) {
    return (
      <div className="rounded-lg p-3 text-xs my-2" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
        Mermaid diagram error: {error.slice(0, 160)}
        <pre className="code-editor mt-2 whitespace-pre-wrap" style={{ color: "var(--text-2)" }}>{code}</pre>
      </div>
    );
  }
  if (!svg) return <div className="skeleton h-32 w-full my-2" />;
  return <div className="my-3 flex justify-center overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export const Markdown = memo(function Markdown({
  content,
  sources,
  knowledge,
}: {
  content: string;
  sources?: Array<{ url: string; title: string; hostName: string }>;
  knowledge?: Array<{ n: number; fileName: string; href: string; idx?: number }>;
}) {
  // split off mermaid blocks so they render as diagrams
  const blocks: Array<{ type: "md" | "mermaid"; text: string }> = [];
  const regex = /```mermaid\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(content)) !== null) {
    if (m.index > last) blocks.push({ type: "md", text: content.slice(last, m.index) });
    blocks.push({ type: "mermaid", text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < content.length) blocks.push({ type: "md", text: content.slice(last) });

  // Project-knowledge citations: [K1] becomes an in-app link to the source
  // file when the message carries retrieval metadata.
  const linkKnowledge = (text: string) => {
    if (!knowledge?.length) return text;
    return text.replace(/\[K(\d+)\]/g, (full, raw) => {
      const n = Number(raw);
      return knowledge.some((k) => k.n === n) ? `[K${n}](#knowledge-${n})` : full;
    });
  };

  return (
    <div className="md chat-response-prose">
      {blocks.map((b, i) =>
        b.type === "mermaid" ? (
          <Mermaid key={i} code={b.text.trim()} />
        ) : (
          <ReactMarkdown
            key={i}
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[rehypeHighlight, rehypeKatex]}
            components={{
              pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
              a: ({ href, children, ...props }) => {
                if (href?.startsWith("#knowledge-")) {
                  const n = Number(href.slice("#knowledge-".length));
                  const k = knowledge?.find((item) => item.n === n);
                  if (k) {
                    return (
                      <a className="cite" href={k.href} title={`${k.fileName}${typeof k.idx === "number" ? ` — chunk ${k.idx + 1}` : ""}`}>
                        {children}
                      </a>
                    );
                  }
                }
                const numeric = /^\[(\d+)\]$/.test(String(children)) || /^\d+$/.test(String(children));
                if (numeric && sources?.length && href?.startsWith("#")) {
                  const idx = Number(String(children).replace(/\D/g, "")) - 1;
                  const src = sources[idx];
                  if (src) {
                    return (
                      <a className="cite" href={src.url} target="_blank" rel="noopener noreferrer" title={`${src.title} — ${src.hostName}`}>
                        {String(children).replace(/\D/g, "")}
                      </a>
                    );
                  }
                }
                return (
                  <a href={href} target={href?.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" {...props}>
                    {children}
                  </a>
                );
              },
            }}
          >
            {linkKnowledge(b.text)}
          </ReactMarkdown>
        ),
      )}
    </div>
  );
});
