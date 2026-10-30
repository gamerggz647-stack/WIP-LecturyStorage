// Middleware (updateSession) refreshes the activity cookie on every request,
// so this endpoint only needs to exist and return quickly.
export function POST() {
  return new Response(null, { status: 204 });
}
