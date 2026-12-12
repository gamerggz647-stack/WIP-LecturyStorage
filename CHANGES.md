# Folium update

Copy these files over your project (same paths) and delete `components/EduIllustration.tsx`.
Then `npm run dev`. Checked here: `tsc`, `eslint`, `next build`, and a browser run of the screens below.

## 1. New UI, name, themes
- App is **Folium**: titles, manifest, login, sidebar. Logo is a placeholder leaf: replace the SVG in `components/Logo.tsx`.
- 5 themes + System: Paper, Midnight, Nord, Sepia, High contrast (`app/globals.css`, one block each; names in `lib/themes.ts`). Old saved "light"/"dark" still work.
- Rules the design follows (written at the top of `globals.css`): one accent per theme, flat (no gradients, glow, glass), small radii, text contrast 4.5:1, one icon style. Fonts: IBM Plex Sans + Plex Serif (titles only).
- New layout from your Figma: sidebar (menu, devices, storage meter, language, theme, account), file table with Name / Modified / Size, dark "present from your phone" band on Home.
- Cut: the four stat cards, the login illustration, the header bar on desktop, per-row hover icons (now one "..." menu).
- Not taken from the Figma (not in Folium): workspaces, Shared links, sequence builder, title cards.

## 2. Full screen
- Big Screen: **F11** (or **F**, or the button) now enters/leaves full screen through the page itself, on the waiting screen too, and it stays on when a presentation starts.
- Bar over the slide: back, "2 of 4", next, Full screen [F11]. It appears on mouse move, hides after 2.5 s with the pointer. Its buttons never take keyboard focus, so a clicker's Space/Enter keep turning pages.
- A page cannot enter full screen from the phone: browsers need a key press or click on the PC itself. F11 on the waiting screen once is enough.

## 3. Convert & present
- DOCX/PPTX rows get **Convert & present**: makes the PDF, then opens the Present dialog on it. PPTX also keeps direct **Present**. "Convert to PDF" is in the row menu.
- A converter that was asleep shows "Starting the converter…" after 6 s. The app also wakes it when it opens.
- The server part already existed (Gotenberg). It needs a host: `converter/` has the Dockerfile and the Hugging Face steps (free). Until `GOTENBERG_URL` is set the buttons stay hidden.

## Yours to do
- Logo: `components/Logo.tsx`, `public/icons/*` and the colours in `public/sw.js` (not in the zip I got, so untouched).
- `app/scan/page.tsx` is restyled but its text is still English only.
- Run `npm test` (your tests were not in the zip).
- The converter Dockerfile was not run here (no Docker); the README says what to do if the Space build complains.

Also fixed: a React warning in `Toasts.tsx` and `Uploads.tsx` (`getServerSnapshot` returned a new array each call).
