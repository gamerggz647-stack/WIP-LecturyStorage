import { Suspense } from "react";
import { notFound } from "next/navigation";
import Explorer from "@/components/Explorer";
import { logout } from "@/app/login/actions";
import { loadView } from "@/lib/data";

export default function Home() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const view = await loadView(null);
  if (!view) notFound();
  return <Explorer folderId={null} {...view} logout={logout} />;
}
