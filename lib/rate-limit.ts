/**
 * Persistent, per-IP rate limiting backed by the `rate_limit_hit` RPC
 * (sql/006_maintenance.sql). Server-only: it uses the service-role client.
 *
 * Fails OPEN: if the RPC is missing or errors (e.g. the SQL has not been
 * applied yet), requests are allowed and the problem is logged.
 */
import { createHash } from "node:crypto";
import { admin } from "@/lib/supabase/admin";

/**
 * All limits in one place. Generous on purpose: on a campus NAT many users
 * share one public IP. Keyed per IP only — keying /qr/status by QR id would
 * let anyone bypass the limit with fresh random ids.
 *
 * The two signed-in routes are keyed by user id instead (`convert:<uid>`):
 * a class behind one NAT may convert a whole folder at once, and one
 * account must not be able to spend everyone's budget.
 */
export const LIMITS = {
  qrCreate: { max: 30, windowSeconds: 60 },
  qrStatus: { max: 600, windowSeconds: 60 },
  /** Each conversion is CPU time on the Gotenberg service. */
  convert: { max: 30, windowSeconds: 300 },
  /** Each import makes the server download a file from the internet. */
  import: { max: 30, windowSeconds: 300 },
  /** Guest mode (app/api/guest). Per IP and generous: a whole class joins from one campus address. */
  guestCreate: { max: 20, windowSeconds: 600 },
  guestJoin: { max: 120, windowSeconds: 300 },
  /** Per guest (keyed by the token's hash): each upload is a place in the pool and a Storage write. */
  guestUpload: { max: 30, windowSeconds: 600 },
} as const;

/** Client IP as reported by the platform (Vercel sets x-real-ip). */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** Raw IPs are never stored: only a truncated SHA-256 of them. */
export function ipKey(ip: string): string {
  return createHash("sha256").update(ip).digest("hex").slice(0, 24);
}

export async function rateLimit(
  key: string,
  max: number,
  windowSeconds: number,
): Promise<{ ok: boolean; retryAfter: number }> {
  // Same fixed windows as the SQL function: floor(epoch / window) * window.
  const now = Date.now() / 1000;
  const retryAfter = Math.max(1, Math.ceil(windowSeconds - (now % windowSeconds)));
  try {
    const { data, error } = await admin.rpc("rate_limit_hit", {
      p_key: key,
      p_window_seconds: windowSeconds,
      p_max_hits: max,
    });
    if (error) {
      console.error("rate limit: rate_limit_hit failed (allowing request):", error.message);
      return { ok: true, retryAfter };
    }
    return { ok: data !== false, retryAfter };
  } catch (e) {
    console.error("rate limit: rate_limit_hit threw (allowing request):", e);
    return { ok: true, retryAfter };
  }
}
