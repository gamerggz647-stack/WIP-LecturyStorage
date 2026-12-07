export const ROLE_COOKIE = "sl_role"; // "control" | "screen"

export type Role = "control" | "screen";

export function isRole(v: unknown): v is Role {
  return v === "control" || v === "screen";
}
