import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  DEFAULT_TIMEOUT,
  IDLE_COOKIES,
  LAST_COOKIE,
  POLICY_COOKIE,
  TIMEOUT_COOKIE,
  cookieOpts,
} from "@/lib/session-policy";

function clearIdle(res: NextResponse) {
  IDLE_COOKIES.forEach((n) => res.cookies.delete(n));
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isLogin = path.startsWith("/login");
  const isPublic =
    isLogin ||
    path === "/api/qr/create" ||
    path === "/api/qr/status" ||
    path === "/display" ||
    path === "/api/control/join";
  const isApi = path.startsWith("/api/");
  const isChoice = path === "/session-choice";

  // Signed out
  if (!user) {
    if (!isPublic) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      const redirect = NextResponse.redirect(url);
      clearIdle(redirect);
      return redirect;
    }
    clearIdle(response); // fresh login must ask again
    return response;
  }

  // Signed in: apply this device's session policy
  const policy = request.cookies.get(POLICY_COOKIE)?.value;

  if (policy === "timer") {
    const minutes = Number(request.cookies.get(TIMEOUT_COOKIE)?.value) || DEFAULT_TIMEOUT;
    const last = Number(request.cookies.get(LAST_COOKIE)?.value) || 0;
    const now = Date.now();

    if (last && now - last > minutes * 60_000) {
      await supabase.auth.signOut(); // setAll() clears the auth cookies on `response`
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "?reason=timeout";
      const redirect = NextResponse.redirect(url);
      response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      clearIdle(redirect);
      return redirect;
    }
    if (!last || now - last > 30_000) {
      response.cookies.set(LAST_COOKIE, String(now), cookieOpts());
    }
  }

  if (isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  // No choice made on this device yet -> ask
  if (!policy && !isChoice && !isApi) {
    const url = request.nextUrl.clone();
    url.pathname = "/session-choice";
    return NextResponse.redirect(url);
  }

  return response;
}
