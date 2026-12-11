import { Suspense } from "react";
import { cookies } from "next/headers";
import BigScreen from "@/components/BigScreen";
import { ScreenSkeleton } from "@/components/Skeleton";
import { ROLE_COOKIE, isRole } from "@/lib/role";

export const metadata = { title: "Big Screen" };

export default function DisplayPage() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <Screen />
    </Suspense>
  );
}

async function Screen() {
  const role = (await cookies()).get(ROLE_COOKIE)?.value;
  return <BigScreen role={isRole(role) ? role : null} />;
}
