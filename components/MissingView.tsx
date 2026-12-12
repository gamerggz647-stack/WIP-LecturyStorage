import Link from "next/link";
import { getT } from "@/lib/i18n/server";

/**
 * The page for an address that leads nowhere — a file, a folder or a presentation
 * that was deleted, or a mistyped address (app/not-found.tsx and app/(app)/not-found.tsx).
 *
 * `fill`: alone on the screen, in the middle; otherwise inside the frame of the library.
 */
export default async function MissingView({ fill = false }: { fill?: boolean }) {
  const { t } = await getT();
  return (
    <div className={fill ? "grid min-h-dvh place-items-center p-6" : "py-10"}>
      <div className="mx-auto flex w-full max-w-md flex-col items-center gap-3 text-center">
        <p className="font-serif text-6xl font-semibold tabular-nums text-muted">404</p>
        <h1 className="page-title">{t.pages.missing}</h1>
        <p className="text-sm leading-relaxed text-muted">{t.pages.missingHint}</p>
        <Link href="/" className="btn btn-primary mt-2">
          {t.pages.home}
        </Link>
      </div>
    </div>
  );
}
