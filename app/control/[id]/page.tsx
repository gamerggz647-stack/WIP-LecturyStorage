import { Suspense } from "react";
import { notFound } from "next/navigation";
import ControlPanel from "@/components/ControlPanel";
import { RemoteSkeleton } from "@/components/Skeleton";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";

export const metadata = { title: "Control" };

export default function ControlPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<RemoteSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  // RLS: only the owner can read their sessions. A query error (e.g. a missing
  // column) must not look like "no such session" — that turned a broken schema
  // into a confusing 404 page.
  const { data: s, error } = await supabase
    .from("control_sessions")
    .select("id, channel_key, current_page, status, expires_at, file_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!s) notFound();

  // An ended or expired session is a normal state — say so instead of a 404.
  if (s.status !== "active" || new Date(s.expires_at) < new Date()) {
    const { t } = await getT();
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <p className="text-sm text-muted">{t.control.ended}</p>
      </main>
    );
  }

  const { data: file } = await supabase.from("files").select("name").eq("id", s.file_id).maybeSingle();

  return (
    <ControlPanel
      sessionId={s.id}
      channelKey={s.channel_key}
      name={file?.name ?? ""}
      initialPage={s.current_page}
    />
  );
}
