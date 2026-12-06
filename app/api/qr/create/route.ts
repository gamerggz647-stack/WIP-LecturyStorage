import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";

export async function POST() {
  const secret = randomBytes(32).toString("hex");
  const secret_hash = createHash("sha256").update(secret).digest("hex");
  const { data, error } = await admin.from("qr_logins").insert({ secret_hash }).select("id").single();
 if (error) {
  console.error("qr create:", error);
  return NextResponse.json({ error: "Failed.", detail: error.message }, { status: 500 });
 }
 return NextResponse.json({ id: data.id, secret });
}
