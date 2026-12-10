import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { LIMITS, clientIp, ipKey, rateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const { max, windowSeconds } = LIMITS.qrCreate;
  const limit = await rateLimit(`qr:create:${ipKey(clientIp(request))}`, max, windowSeconds);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
    );
  }

  const secret = randomBytes(32).toString("hex");
  const secret_hash = createHash("sha256").update(secret).digest("hex");
  const { data, error } = await admin.from("qr_logins").insert({ secret_hash }).select("id").single();
  if (error) {
    console.error("qr create:", error);
    return NextResponse.json({ error: "Failed." }, { status: 500 });
  }
  return NextResponse.json({ id: data.id, secret });
}
