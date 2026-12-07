import { cookies } from "next/headers";
import BigScreen from "@/components/BigScreen";
import { ROLE_COOKIE, isRole } from "@/lib/role";

export const metadata = { title: "Big Screen" };

export default async function DisplayPage() {
  const role = (await cookies()).get(ROLE_COOKIE)?.value;
  return <BigScreen role={isRole(role) ? role : null} />;
}
