# Lecture Storage — final report

Project: Next.js 16.5.1 (App Router, Turbopack, `cacheComponents`) + Supabase lecture file manager with phone-controlled presenting.
This report covers the whole job: Phases 0–5. What is implemented, what was checked, and what still needs a person with a Supabase project and two devices.

## A. Implementation

| Phase | Status |
| --- | --- |
| 0 – Reconnaissance, ESLint config | Done |
| 1 – Small fixes | Done |
| 2 – Annotation upgrades (rectangle, spotlight, colours, per-page ink, undo, throttled drawing) | Done, checks pass, needs manual testing |
| 3 – Convert to PDF during upload (Gotenberg, `sql/007`, `/api/convert`) | Done, checks pass, needs Gotenberg + manual testing |
| 4 – Import from a link (`/api/import`, SSRF protection) | Done, checks pass, needs manual testing per provider |
| 5A – Phone remote polish | Done, checks pass, needs manual testing |
| 5B – Library polish | Done, checks pass, needs manual testing |
| 5C – PWA (manifest, icons, service worker, install button) | Done, checks pass; install and offline page verified in a headless browser, needs real-device testing |
| 6 – Unique features | Not started, as instructed |

### Phase 5A — phone remote
- Slide strip on the remote: real thumbnails of the slides, tap a slide to jump to it, swipe left/right on the slide counter.
- The phone loads the file itself through `/api/control/file` (owner only, short-lived signed address) and draws only the slides near the middle of the strip. If the file cannot be loaded, the strip shows slide numbers instead of pictures.
- Vibration on slide changes where the browser supports it (iOS Safari does not).
- Wake Lock on the phone and on the Big Screen, re-acquired when the tab becomes visible; a no-op where the API is missing.
- Connection indicator: "Display connected" / "Reconnecting…" / "Waiting for the display…". After a reconnection the remote asks the display for its state again and returns to the slide that is really showing; no second channel or session is created.
- The display and the remote both remember the current slide in `control_sessions.current_page` (debounced).

### Phase 5B — library
- First-page thumbnails for PDF rows, and for Office documents that already have a PDF. They are drawn in the browser by pdf.js from the real file (lazy, two at a time, remembered for the visit). Nothing is generated or guessed: a file that cannot be read keeps its file-type icon.
- "Present" offers "Continue from slide N" when the file was presented before and stopped past slide 1 (new `/api/control/last`; `/api/control/create` accepts `resume`).
- Skeleton loaders: library pages while they open, search results, the next rows of "Show more", and the screen list of the Present dialog.
- "Show more" now appends rows in place (new server action `app/actions/list.ts`) instead of navigating to a longer address, so the list no longer collapses and the scroll position is kept.
- Toasts for failures that are easy to miss: failed uploads (also while the upload panel is minimized; several at once become one message), failed PDF conversions, refused rename/delete/star/download/restore/purge actions, and failed searches or "Show more" requests. Drag-and-drop and the XHR progress bar are unchanged.

### Phase 5C — app as an installable app (PWA)
- `/manifest.webmanifest` is served by a route and localized per visitor: name, description, `lang`, the two shortcuts ("Scan QR", "Big Screen") follow the `lang` cookie (en / ru / uz).
- Icons 192/512 plus maskable variants and an 180 px Apple touch icon, generated and pixel-checked (safe zone 80 %, transparent tile corners for the square ones).
- `theme-color` follows the theme (light `#ffffff`, dark `#0b1428`), set before first paint and kept current on theme change; `document.lang` follows the language.
- An "Install app" button in the app shell footer (all three languages). On iOS, where there is no install prompt, it shows the Add-to-Home-Screen hint instead.
- The service worker (`/sw.js`) **stores nothing**: it handles page visits only, and when the network fails it shows one offline page (in the visitor's language and theme). No `caches`, no IndexedDB, no local storage — verified by 7 unit tests and confirmed in the browser (Cache Storage stayed empty). Private files (signed addresses) are never cached.

### Polish across the app (this pass)
- Every loading state has a real skeleton (library, search, login, remote, screen list); error and not-found pages exist per segment in all three languages.
- The QR sign-in block pauses with back-off when the server calls a code expired long before its time, instead of minting codes without pause.
- The trash page reads the clock at request time (its cutoff moves with the clock), which removes the last of our own "unstable value" log noise during link prefetches; the `home_stats` fallback no longer logs a framework-internal abort as a database failure.
- The sign-in library still schedules one internal timer that reads the clock while a prefetch render is in flight. This comes from `@supabase/ssr`'s wiring (no option exists to change it); the pages render correctly, and it is one log line per data page during prefetch only. Known and accepted.

## B. Files changed in Phase 5 (on top of Phases 0–4)

New:
- `lib/remote.ts`, `lib/display.ts`, `lib/control-session.ts`
- `components/PptxSlide.tsx`, `components/FileThumb.tsx`, `components/Skeleton.tsx`, `components/Toasts.tsx`, `components/Pwa.tsx`, `components/ErrorView.tsx`, `components/MissingView.tsx`
- `app/api/control/file/route.ts`, `app/api/control/last/route.ts`, `app/api/thumb/route.ts`
- `app/actions/list.ts`
- `app/manifest.webmanifest/route.ts`, `public/sw.js`, `public/icons/` (5 PNGs)
- `app/error.tsx`, `app/not-found.tsx`, `app/(app)/error.tsx`, `app/(app)/not-found.tsx`
- `tests/remote.test.mjs`, `tests/sw.test.mjs`

Modified:
- `components/ControlPanel.tsx` (rewritten), `PdfDisplay.tsx`, `PptxDisplay.tsx`, `BigScreen.tsx`, `ControlModal.tsx`, `Explorer.tsx`, `Uploads.tsx`, `TrashView.tsx`, `AppShell.tsx`, `QrApprove.tsx`, `QrLogin.tsx`, `Icons.tsx`
- `app/api/control/create/route.ts`, `lib/supabase/realtime.ts`, `lib/data.ts`, `lib/paging.ts`, `lib/i18n/dictionaries.ts` (English, Russian, Uzbek)
- `app/(app)/page.tsx`, `files/page.tsx`, `folder/[id]/page.tsx`, `recent/page.tsx`, `starred/page.tsx`, `trash/page.tsx`, `app/layout.tsx`, `app/(app)/layout.tsx`, `app/display/page.tsx`, `app/login/page.tsx`, `app/control/[id]/page.tsx`, `app/session-choice/page.tsx`, `app/qr/approve/page.tsx`
- `docs/configuration.md` (Phase 5 + PWA sections)

Not touched on purpose: upload drag-and-drop and XHR progress, authentication, QR login, RLS policies, the database schema.

## C. Database

- This environment has no access to your Supabase project. Nothing was applied anywhere.
- No new migration is needed for Phases 4 and 5. They use existing tables and columns.
- `sql/007_files_conversion.sql` (Phase 3) must be applied by you in the SQL editor before "Convert to PDF" works.
- The archive you sent contains only `sql/007`; `sql/001`, `002`, `006` are missing from it, and the SQL files `003`–`005` sit in the project root instead of `sql/`. `supabase-schema.sql` in the root is an empty (0-byte) file.
- Phase 5B reuses `control_sessions.current_page` (created by `005_control_sessions_align.sql`) to remember where a presentation stopped.

## D. Verification

Commands actually run on the final code (label `final`):

| Check | Result |
| --- | --- |
| `npm run lint` (ESLint) | exit 0 — 0 errors, 0 warnings (the two pre-existing warnings were resolved in this pass) |
| `npx tsc --noEmit` | exit 0 — 0 errors |
| `npm run build` | exit 0 — all routes build, including `/manifest.webmanifest` |
| `npm test` | 79 tests, 79 pass (annotation, conversion, link import, remote rules, service-worker policy) |

### What was checked in a browser

The built app was opened in a headless Chrome against a local stand-in for the
Supabase APIs (sign-in, database, storage, realtime relay — `scripts/mock_supabase.mjs`,
for checks only, not part of the deliverable):

- Sign-in, session choice, role choice; library pages with stats and rows; PDF thumbnails drawn (all images loaded).
- Manifest served localized for en / ru / uz cookies; all five icons 200 `image/png`.
- Chrome fired `beforeinstallprompt` (the app is installable) and the "Install app" button appeared.
- Service worker registered and controlling; Cache Storage stayed empty after the visit (nothing is stored).
- Big Screen presenting a PDF (canvas content verified by pixel sampling), at phone width (390 px) without horizontal overflow.
- The server log stayed clean of our own "unstable value"/"During prerendering" messages while walking all pages.

### The four states

- **Tested successfully**: lint, tsc, build, 79 unit tests; in the headless browser — sign-in, library with thumbnails, manifest (3 languages), icons, theme-colour meta, service worker with empty caches, install prompt, Big Screen canvas, phone width.
- **Implemented but not executable in this environment**: downloads from Google Drive / OneDrive / Dropbox (no internet access to those services); Gotenberg conversion (service not run); real Supabase realtime (verified against the stand-in relay only).
- **Requires manual testing**: real-device install (Android/desktop Chrome UI, iOS Add to Home Screen), offline page on a real network loss, Wi-Fi interruption reconnection, annotation tools on a touch screen, dark mode on a phone, vibration.
- **Not implemented**: none of the requested features; Phase 6 was not started, as instructed.

Not verified, and why:
- No image viewing was possible in this session (the model used cannot read images); icons and the Big Screen canvas were verified by pixel sampling instead of visually.
- The realtime channel between display and remote was verified against the stand-in relay; the remote reached "Waiting for the display" and the display presented, but the full connected handshake was still pending when the step budget ran out — re-verify on a real Supabase project.
- The production build needs `NEXT_PUBLIC_SUPABASE_URL` to be set while it runs (the check script sets placeholder values for the build only). This is how the project was written already, not a change of this work.
- The Gotenberg Docker/Fly files were not built or started.

## E. Environment variables

No new variable is required for Phases 4 and 5.

| Variable | Required | Where |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Already used by the project | Vercel project settings → Environment Variables (or `.env.local` for local development; never commit it) |
| `GOTENBERG_URL` | Only for "Convert to PDF" | Vercel project settings; must be `https://…` and reachable from the app |
| `GOTENBERG_AUTH` | Optional; only if your Gotenberg is protected by basic auth | Vercel project settings |

The service-role key is used on the server only (signed file addresses). It is never sent to the browser.

## F. Manual testing checklist

1. QR login on the phone.
2. Present a PDF: next/previous, pointer, highlighter, pen, rectangle, spotlight, colours, undo, clear, black screen.
3. Remote: thumbnails appear in the slide strip; tap a slide to jump; swipe on the slide counter; phone vibrates (Android); screen stays awake on phone and Big Screen.
4. Turn Wi-Fi off on the phone for 10 seconds: the indicator shows "Reconnecting…", then "Display connected", and the remote returns to the slide on the screen.
5. End a presentation at slide 10, present the same file again: the dialog offers "Continue from slide 10".
6. Present a PPTX.
7. Upload a PPTX with "Also create a PDF" ticked (needs Gotenberg and `sql/007`).
8. Import by link: a public Google Drive file, a OneDrive share, a Dropbox link (`dl=1`), a direct `.pdf` link; a private link must give a clear message.
9. Library: PDF rows show their first page; "Show more" adds rows without jumping; a failed upload shows a message at the top of the screen.
10. Trash: restore and delete forever.
11. PWA: install on Android/desktop Chrome ("Install app" in the side menu); on iOS use Share → Add to Home Screen; then open from the home screen and check the status bar colour in light and dark theme. Turn the network off and open the app: the offline page appears in the chosen language and theme.

## G. Delivery

`lecture-storage.zip` in this folder contains the complete project.

```bash
unzip lecture-storage.zip
cd lecture-storage
npm install
# local development: put your Supabase keys in .env.local (never commit it)
npm run dev
```

Checks: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build` (the build needs the Supabase URL and keys in the environment).

## Open points

- Phase 5C is implemented and verified as far as this environment allows (see D); the remaining checks are in the manual testing checklist, item 11.
- The one remaining server-log line per data page during link prefetches comes from `@supabase/ssr`'s internal timer (no option exists to change it); pages render correctly. Known and accepted.
- **Phase 6** was not started, as instructed. Which feature should be built first: A presenter view, B student follow-along, C annotated handout, D walk-up flow, or E gyroscope air-pointer?
