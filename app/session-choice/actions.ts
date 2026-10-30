"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  DEFAULT_TIMEOUT,
  LAST_COOKIE,
  POLICY_COOKIE,
  TIMEOUT_COOKIE,
  TIMEOUT_OPTIONS,
  cookieOpts,
} from "@/lib/session-policy";

export async function setSessionPolicy(formData: FormData) {
  const policy = formData.get("policy") === "timer" ? "timer" : "keep";
  const asked = Number(formData.get("minutes"));
  const minutes = (TIMEOUT_OPTIONS as readonly number[]).includes(asked) ? asked : DEFAULT_TIMEOUT;

  const jar = await cookies();
  const opts = cookieOpts();
  jar.set(POLICY_COOKIE, policy, opts);
  if (policy === "timer") {
    jar.set(TIMEOUT_COOKIE, String(minutes), opts);
    jar.set(LAST_COOKIE, String(Date.now()), opts);
  } else {
    jar.delete(TIMEOUT_COOKIE);
    jar.delete(LAST_COOKIE);
  }
  redirect("/");
}
