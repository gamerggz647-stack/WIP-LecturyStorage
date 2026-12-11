import { Suspense } from "react";
import QrApprove from "@/components/QrApprove";
import { ChoiceSkeleton } from "@/components/Skeleton";

export default function ApprovePage() {
  return (
    <Suspense fallback={<ChoiceSkeleton />}>
      <QrApprove />
    </Suspense>
  );
}
