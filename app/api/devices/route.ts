import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** A device counts as online while its heartbeat (the assignment poll) is fresh. */
const ONLINE_MS = 45_000;

function validClientId(v: unknown): v is string {
  return typeof v === "string" && /^[\w-]{8,64}$/.test(v);
}

function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.trim().slice(0, 80);
  return n || null;
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const now = new Date().toISOString();
  const [{ data: devices }, { data: active }] = await Promise.all([
    supabase.from("devices").select("id,name,role,last_seen").order("name"),
    supabase.from("control_sessions").select("device_id").eq("status", "active").gt("expires_at", now),
  ]);
  const presenting = new Set(
    (active ?? []).map((s) => s.device_id).filter((id): id is string => typeof id === "string"),
  );

  return NextResponse.json({
    devices: (devices ?? []).map((d) => ({
      id: d.id,
      name: d.name,
      role: d.role,
      online: Date.now() - new Date(d.last_seen).getTime() < ONLINE_MS,
      presenting: presenting.has(d.id),
    })),
  });
}

/** Register (or re-register) this browser. Never trusts a client-supplied user id. */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  if (!validClientId(body?.clientId)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const clientId: string = body.clientId;
  const role = body?.role === "screen" ? "screen" : "control";

  // A re-registration keeps the stored name (renames go through PATCH).
  const { data: existing } = await supabase
    .from("devices")
    .select("id")
    .eq("client_id", clientId)
    .maybeSingle();

  const row: Record<string, unknown> = {
    user_id: user.id,
    client_id: clientId,
    role,
    last_seen: new Date().toISOString(),
  };
  if (!existing) row.name = cleanName(body?.name) ?? "Device";
  const { data, error } = await supabase
    .from("devices")
    .upsert(row, { onConflict: "user_id,client_id" })
    .select("id,name")
    .single();
  if (error || !data) return NextResponse.json({ error: "could not register device" }, { status: 500 });
  return NextResponse.json({ device: data });
}

/** Rename a registered device. */
export async function PATCH(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  if (!validClientId(body?.clientId)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const name = cleanName(body?.name);
  if (!name) return NextResponse.json({ error: "bad request" }, { status: 400 });

  const { data, error } = await supabase
    .from("devices")
    .update({ name })
    .eq("client_id", body.clientId)
    .select("id,name")
    .single();
  if (error || !data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ device: data });
}
