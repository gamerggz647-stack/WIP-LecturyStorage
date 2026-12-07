"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ROLE_COOKIE, type Role } from "@/lib/role";
import { cookieOpts } from "@/lib/session-policy";

async function setRole(role: Role) {
  const jar = await cookies();
  jar.set(ROLE_COOKIE, role, cookieOpts());
  revalidatePath("/", "layout");
}

/** Big Screen exit / AppShell switch: change the role and stay in control of navigation. */
export async function switchRole(role: Role) {
  await setRole(role);
}

/** /choose-role forms: set the role, then land where it belongs. */
export async function chooseRole(formData: FormData) {
  const role: Role = formData.get("role") === "screen" ? "screen" : "control";
  await setRole(role);
  redirect(role === "screen" ? "/display" : "/");
}
