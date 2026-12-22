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
import { ROLE_COOKIE, isRole } from "@/lib/role";

function clearIdle(res: NextResponse) {
  IDLE_COOKIES.forEach((n) => res.cookies.delete(n));
}

/**
 * getUser() may refresh the auth tokens; setAll() then writes them onto the
 * pass-through `response`. Any other response we return must carry them too,
 * or the browser keeps the old (soon invalid) tokens. Pass `response` at call
 * time: setAll() reassigns it.
 */
function withCookies<T extends NextResponse>(from: NextResponse, to: T): T {
  from.cookies.getAll().forEach((c) => to.cookies.set(c));
  return to;
}

function redirectWith(response: NextResponse, url: URL) {
  return withCookies(response, NextResponse.redirect(url));
}

function jsonWith(response: NextResponse, body: unknown, init?: ResponseInit) {
  return withCookies(response, NextResponse.json(body, init));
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

  // getClaims() checks the token's signature locally (asymmetric signing keys),
  // so most requests skip the round trip to the Auth server that getUser() makes.
  // It still refreshes an expired session.
  const { data: auth } = await supabase.auth.getClaims();
  const user = auth?.claims;

  const path = request.nextUrl.pathname;
  const isLogin = path.startsWith("/login");
  const isPublic =
    isLogin ||
    path === "/api/qr/create" ||
    path === "/api/qr/status";
  const isApi = path.startsWith("/api/");
  const isChoice = path === "/session-choice";
  const isRoleChoice = path === "/choose-role";
  // /display is NOT public: a Big Screen shows one account's files, so a
  // signed-out or timed-out screen takes the same /login redirect as any
  // other page below.

  // Guest mode (/guest and /api/guest) is for people without an account. It has
  // its own token (lib/guest-server.ts), so none of the account rules below
  // (sign-in, session policy, device role) apply to it, signed in or not.
  if (path === "/guest" || path.startsWith("/guest/") || path.startsWith("/api/guest/")) {
    return response;
  }

  // Signed out
  if (!user) {
    if (!isPublic) {
      if (isApi) {
        // fetch() callers need a real 401, not the /login page
        const denied = jsonWith(response, { error: "unauthorized" }, { status: 401 });
        clearIdle(denied);
        return denied;
      }
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      const redirect = redirectWith(response, url);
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
      await supabase.auth.signOut({ scope: "local" }); // this device only; setAll() clears the auth cookies on `response`
      if (isPublic && !isLogin) {
        // Only the public QR API endpoints (see isPublic) continue signed out.
        clearIdle(response);
        return response;
      }
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "?reason=timeout";
      const out = isApi
        ? jsonWith(response, { error: "session expired" }, { status: 401 })
        : redirectWith(response, url);
      clearIdle(out);
      return out;
    }
    if (!last || now - last > 30_000) {
      response.cookies.set(LAST_COOKIE, String(now), cookieOpts());
    }
  }

  if (isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return redirectWith(response, url);
  }

  // No choice made on this device yet -> ask
  if (!policy && !isChoice && !isApi) {
    const url = request.nextUrl.clone();
    url.pathname = "/session-choice";
    return redirectWith(response, url);
  }

  // Device role: ask once per device (after authentication), and keep
  // Big Screens on /display instead of the file browser.
  const role = request.cookies.get(ROLE_COOKIE)?.value;
  if (!isApi && !isLogin && !isChoice && !isRoleChoice && path !== "/display") {
    if (!isRole(role)) {
      const url = request.nextUrl.clone();
      url.pathname = "/choose-role";
      url.search = "";
      return redirectWith(response, url);
    }
    if (role === "screen") {
      const url = request.nextUrl.clone();
      url.pathname = "/display";
      url.search = "";
      return redirectWith(response, url);
    }
  }

  return response;
}
