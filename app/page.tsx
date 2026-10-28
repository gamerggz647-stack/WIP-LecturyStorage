import { Suspense } from "react";
import { notFound } from "next/navigation";
import { loadView } from "@/lib/data";
import Explorer from "@/components/Explorer";
import { logout } from "@/app/login/actions";

async function Content() {
  const view = await loadView(null);
  if (!view) notFound();
  return <Explorer folderId={null} {...view} logout={logout} />;
}

export default function Home() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content />
    </Suspense>
  );
}
