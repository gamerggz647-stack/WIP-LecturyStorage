import { Suspense } from "react";
import { login } from "@/app/login/actions";
import QrLogin from "@/components/QrLogin";

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<main className="mx-auto flex min-h-screen w-full max-w-md items-center p-6">Loading sign in…</main>}>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const params = await searchParams;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <h1 className="text-2xl font-semibold">Lecture Storage</h1>
      <p className="mt-2 text-sm text-neutral-600">Sign in to access your lecture materials.</p>
      <form action={login} className="mt-6 space-y-4">
        <label className="block space-y-1 text-sm">
          <span>Email</span>
          <input name="email" type="email" autoComplete="email" required className="w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Password</span>
          <input name="password" type="password" autoComplete="current-password" required className="w-full rounded-lg border px-3 py-2" />
        </label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button className="w-full rounded-lg bg-black px-4 py-2 text-white">Sign in</button>
      </form>
      <div className="my-6 flex items-center gap-3 text-xs text-neutral-400">
        <span className="h-px flex-1 bg-neutral-200" />
        <span>OR SIGN IN WITH YOUR PHONE</span>
        <span className="h-px flex-1 bg-neutral-200" />
      </div>
      <QrLogin />
    </main>
  );
}
