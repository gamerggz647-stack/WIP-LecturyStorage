import { NextResponse } from "next/server";

// Uploads moved to the browser: components/Explorer.tsx now uploads directly
// to Supabase Storage (no API route in the middle — Vercel caps request
// bodies at 4.5 MB, which app code cannot lift).
//
// This stub exists so zip overlays overwrite the OLD copy of this file
// instead of leaving it behind. A zip cannot delete files, and the previous
// version of this route imported MAX_UPLOAD_BYTES/QUOTA_BYTES from
// "@/lib/data", which broke the build after those exports moved to
// "@/lib/limits". You may delete the whole app/api/upload folder; nothing
// references it.
export async function POST() {
  return NextResponse.json(
    { error: "Uploads now go directly to storage from the browser." },
    { status: 410 },
  );
}
