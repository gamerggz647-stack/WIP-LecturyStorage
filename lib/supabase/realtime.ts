import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/** Browser-only client that just carries Realtime broadcast messages (no auth, nothing stored). */
export function realtime() {
  client ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  return client;
}

export const EVENT = "m";

/** Messages on channel `s:<channel_key>`. Coordinates are fractions (0..1) of the slide. */
export type Msg =
  | { type: "hello" }
  | { type: "state"; page: number; pages: number; ratio: number; blank: boolean }
  | { type: "nav"; d: 1 | -1 }
  | { type: "blank"; on: boolean }
  | { type: "laser"; x: number | null; y?: number }
  | { type: "draw"; tool: "hl" | "pen"; x: number; y: number; start: boolean }
  | { type: "clear" }
  | { type: "end" };
