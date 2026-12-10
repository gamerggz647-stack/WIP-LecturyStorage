import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/ids";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (!isUuid(id)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const { data } = await admin
    .from("qr_logins")
    .update({ status: "approved", user_id: user.id })
    .eq("id", id)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .select("id");
  if (!data?.length) return NextResponse.json({ error: "QR expired or already used." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
