import { Suspense } from "react";
import QrApprove from "@/components/QrApprove";

export default function ApprovePage() {
  return (
    <Suspense fallback={<main className="p-6">Loading approval…</main>}>
      <QrApprove />
    </Suspense>
  );
}
