export const POLICY_COOKIE = "sl_policy"; // "keep" | "timer"
export const TIMEOUT_COOKIE = "sl_timeout"; // minutes
export const LAST_COOKIE = "sl_last"; // last activity (ms epoch)
export const IDLE_COOKIES = [POLICY_COOKIE, TIMEOUT_COOKIE, LAST_COOKIE] as const;

export const TIMEOUT_OPTIONS = [15, 60, 240] as const; // minutes
export const DEFAULT_TIMEOUT = 60;

export function cookieOpts() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 400,
  };
}
