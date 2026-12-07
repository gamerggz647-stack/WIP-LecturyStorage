import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Browser client with the user's cookie session — the same cookies the
 * server client reads. Used for browser → Supabase Storage uploads, which
 * run under the owner's RLS rights and bypass platform request-body limits
 * (e.g. Vercel's 4.5 MB serverless cap). Call only from client components.
 */
export function browserClient(): SupabaseClient {
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
  return client;
}
