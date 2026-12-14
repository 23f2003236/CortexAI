"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArtifactPanel, type ArtifactData } from "@/components/ArtifactPanel";
import { Loader2 } from "lucide-react";

export default function ArtifactDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const [artifact, setArtifact] = useState<ArtifactData | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    fetch(`/api/artifacts/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Not found"))))
      .then((d) => {
        setArtifact({
          ...d.artifact,
          content: d.artifact.versions?.[0]?.content ?? "",
          versions: d.artifact.versions,
          hasActiveShare: d.hasActiveShare,
        });
        setLoading(false);
      })
      .catch(() => {
        setMissing(true);
        setLoading(false);
      });
  }, [id]);

  if (loading) {
    return <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>;
  }

  if (missing || !artifact) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 px-5 text-center">
        <p className="text-sm" style={{ color: "var(--text-2)" }}>Artifact not found.</p>
        <Link href="/artifacts" className="btn btn-secondary">Back to artifacts</Link>
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 min-h-0 flex">
      <ArtifactPanel
        artifact={artifact}
        variant="page"
        onClose={() => router.push("/artifacts")}
        onUpdated={(a) => setArtifact(a)}
      />
    </div>
  );
}
