import { Suspense } from "react";
import DisplayEntry from "@/components/DisplayEntry";

export const metadata = { title: "Display" };

export default function DisplayPage() {
  return (
    <Suspense fallback={null}>
      <DisplayEntry />
    </Suspense>
  );
}
