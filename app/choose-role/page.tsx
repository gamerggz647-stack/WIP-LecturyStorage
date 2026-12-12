import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { IconMonitor } from "@/components/Icons";
import { LogoMark, Wordmark } from "@/components/Logo";
import { getT } from "@/lib/i18n/server";
import { chooseRole } from "@/app/actions/role";

export const metadata = { title: "Device role" };

export default async function ChooseRolePage() {
  const { t } = await getT();

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <div className="fixed left-4 top-4 flex items-center gap-2.5">
        <LogoMark className="size-7" />
        <Wordmark />
      </div>
      <div className="fixed right-4 top-4 flex items-center gap-2">
        <LangSwitcher />
        <ThemeToggle />
      </div>
      <h1 className="page-title">{t.role.title}</h1>
      <p className="mt-2 text-sm text-muted">{t.role.subtitle}</p>

      <form action={chooseRole} className="mt-6 space-y-3">
        <button
          name="role"
          value="control"
          className="w-full rounded-lg border p-4 text-left transition-colors hover:border-muted hover:bg-surface"
        >
          <span className="block font-medium">{t.role.control}</span>
          <span className="block text-sm text-muted">{t.role.controlHint}</span>
        </button>

        <button
          name="role"
          value="screen"
          className="w-full rounded-lg border p-4 text-left transition-colors hover:border-muted hover:bg-surface"
        >
          <span className="flex items-center gap-2 font-medium">
            <IconMonitor className="size-5 text-muted" />
            {t.role.screen}
          </span>
          <span className="block text-sm text-muted">{t.role.screenHint}</span>
        </button>
      </form>
    </main>
  );
}
