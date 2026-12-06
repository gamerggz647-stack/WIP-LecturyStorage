import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const { id, secret } = await request.json().catch(() => ({}) as { id?: unknown; secret?: unknown });
  if (typeof id !== "string" || typeof secret !== "string") {
    return NextResponse.json({ status: "invalid" }, { status: 400 });
  }
  const hash = createHash("sha256").update(secret).digest("hex");

  const { data: row } = await admin.from("qr_logins").select("*").eq("id", id).maybeSingle();
  if (!row || row.secret_hash !== hash || new Date(row.expires_at) < new Date()) {
    return NextResponse.json({ status: "expired" });
  }
  if (row.status !== "approved") return NextResponse.json({ status: row.status });

  // single use: only one request can flip approved -> used
  const { data: claimed } = await admin
    .from("qr_logins").update({ status: "used" })
    .eq("id", id).eq("status", "approved").select("user_id");
  if (!claimed?.length) return NextResponse.json({ status: "used" });

  const { data: u } = await admin.auth.admin.getUserById(claimed[0].user_id);
  const email = u.user?.email;
  if (!email) return NextResponse.json({ status: "invalid" }, { status: 400 });

  const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const token_hash = link?.properties?.hashed_token;
  if (!token_hash) return NextResponse.json({ status: "invalid" }, { status: 500 });

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash });
  if (error) return NextResponse.json({ status: "invalid" }, { status: 400 });

  return NextResponse.json({ status: "ok" });
}
