import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/ids";
import { LIMITS, clientIp, ipKey, rateLimit } from "@/lib/rate-limit";

const SECRET_RE = /^[0-9a-f]{64}$/i; // 32 random bytes, hex (see /api/qr/create)

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === 32 && y.length === 32 && timingSafeEqual(x, y);
}

export async function POST(request: Request) {
  const { id, secret } = await request.json().catch(() => ({}) as { id?: unknown; secret?: unknown });
  // Malformed input never reaches the database.
  if (!isUuid(id) || typeof secret !== "string" || !SECRET_RE.test(secret)) {
    return NextResponse.json({ status: "invalid" }, { status: 400 });
  }

  const { max, windowSeconds } = LIMITS.qrStatus;
  const limit = await rateLimit(`qr:status:${ipKey(clientIp(request))}`, max, windowSeconds);
  if (!limit.ok) {
    return NextResponse.json(
      { status: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
    );
  }

  const hash = createHash("sha256").update(secret).digest("hex");

  const { data: row } = await admin
    .from("qr_logins")
    .select("id,status,secret_hash,expires_at")
    .eq("id", id)
    .maybeSingle();
  if (!row || typeof row.secret_hash !== "string" || !sameHash(row.secret_hash, hash) || new Date(row.expires_at) < new Date()) {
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
