"use client";

import { useId, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { IconEye, IconEyeOff, IconLock } from "@/components/Icons";

export default function PasswordField({ label }: { label: string }) {
  const t = useT();
  const id = useId();
  const [shown, setShown] = useState(false);

  return (
    <div className="space-y-1.5 text-sm">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      <div className="relative">
        <IconLock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input
          id={id}
          name="password"
          type={shown ? "text" : "password"}
          autoComplete="current-password"
          required
          className="input pl-10 pr-11"
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? t.login.hidePassword : t.login.showPassword}
          aria-pressed={shown}
          className="icon-btn absolute right-1.5 top-1/2 -translate-y-1/2"
        >
          {shown ? <IconEyeOff className="size-4" /> : <IconEye className="size-4" />}
        </button>
      </div>
    </div>
  );
}
