Copy these files over your project (same paths). Nothing else changes.

REPLACE:  app/globals.css, app/layout.tsx, app/login/page.tsx, app/session-choice/page.tsx,
          components/Explorer.tsx, components/LangSwitcher.tsx, components/QrLogin.tsx,
          lib/i18n/dictionaries.ts
NEW:      app/actions/search.ts, components/Icons.tsx, components/ThemeToggle.tsx,
          components/PasswordField.tsx, components/EduIllustration.tsx

layout.tsx uses next/font/google (Inter), downloaded at build time. If your build
machine is offline, delete the Inter import/const and the ${inter.variable} class;
the font stack falls back to system fonts.
