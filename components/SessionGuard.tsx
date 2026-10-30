import { cookies } from "next/headers";
import IdleLogout from "./IdleLogout";
import { POLICY_COOKIE, TIMEOUT_COOKIE, TIMEOUT_OPTIONS } from "@/lib/session-policy";

export default async function SessionGuard() {
  const jar = await cookies();
  if (jar.get(POLICY_COOKIE)?.value !== "timer") return null;
  const minutes = Number(jar.get(TIMEOUT_COOKIE)?.value);
  if (!(TIMEOUT_OPTIONS as readonly number[]).includes(minutes)) return null;
  return <IdleLogout minutes={minutes} />;
}
