import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { DrawMsg, DrawTool, ShapeMsg } from "@/lib/annotate";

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

/**
 * What the active renderer supports; the phone remote shows only these
 * controls. The three optional fields were added with the rectangle and the
 * spotlight: a renderer that omits them is an older one that draws the
 * highlighter and the pen only. `goto` was added with the slide strip of the
 * remote; a renderer that omits it moves one slide at a time only.
 */
export type Caps = {
  pointer: boolean;
  draw: boolean;
  blank: boolean;
  /** Drawing tools the renderer can draw, in display order. */
  tools?: DrawTool[];
  /** The renderer answers the "undo" message. */
  undo?: boolean;
  /** Draw messages may carry a pen colour. */
  colors?: boolean;
  /** The renderer answers the "goto" message (jump to a slide). */
  goto?: boolean;
};

/**
 * Messages on channel `s:<channel_key>`. Coordinates are fractions (0..1) of the slide.
 *
 * Compatibility: every message type an older client knows keeps its shape, and
 * unknown types are ignored by the receiver. `draw.color`, `shape` and `undo`
 * only arrive when the display advertised them in `state.caps`.
 *
 * `hello` and `state` are the sync of the link: the remote asks now and then
 * and after every reconnection, the display answers with what it shows. The
 * remote follows that answer, so it returns to the slide that is really
 * showing after a lost connection, also when a clicker was used meanwhile.
 */
export type Msg =
  | { type: "hello" }
  | { type: "state"; page: number; pages: number; ratio: number; blank: boolean; caps?: Caps }
  | { type: "nav"; d: 1 | -1 }
  /** Jump to `page` (a tile of the slide strip). Only sent when `caps.goto` is set. */
  | { type: "goto"; page: number }
  | { type: "blank"; on: boolean }
  | { type: "laser"; x: number | null; y?: number }
  | DrawMsg
  | ShapeMsg
  | { type: "clear" }
  | { type: "undo" }
  | { type: "end" };
