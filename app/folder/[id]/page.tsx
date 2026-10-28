import { Suspense } from "react";
import { notFound } from "next/navigation";
import Explorer from "@/components/Explorer";
import { logout } from "@/app/login/actions";
import { loadView } from "@/lib/data";

export default function FolderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadView(id);
  if (!view) notFound();
  return <Explorer folderId={id} {...view} logout={logout} />;
}
