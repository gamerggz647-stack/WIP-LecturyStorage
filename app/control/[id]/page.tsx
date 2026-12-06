import { Suspense } from "react";
import { notFound } from "next/navigation";
import ControlPanel from "@/components/ControlPanel";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Control" };

export default function ControlPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={null}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  // RLS: only the owner can read their sessions.
  const { data: s } = await supabase
    .from("control_sessions")
    .select("id, code, channel_key, current_page, status, expires_at, file_id")
    .eq("id", id)
    .maybeSingle();
  if (!s || s.status !== "active" || new Date(s.expires_at) < new Date()) notFound();

  const { data: file } = await supabase.from("files").select("name").eq("id", s.file_id).maybeSingle();

  return (
    <ControlPanel
      sessionId={s.id}
      channelKey={s.channel_key}
      code={s.code}
      name={file?.name ?? ""}
      initialPage={s.current_page}
    />
  );
}
