---
title: Folium Converter
sdk: docker
app_port: 7860
pinned: false
---

# Folium PDF converter

Gotenberg (LibreOffice) in a free Hugging Face Space. Folium sends it a Word or PowerPoint file and gets a PDF back; that is what the **Convert & present** button uses. Nothing else runs here and it stores nothing.

## Set it up (about 10 minutes, free, no card)

1. Make a free account at huggingface.co. **New Space** → name it (e.g. `folium-converter`) → SDK **Docker** → **Blank** → hardware **CPU basic (free)** → **Public** → Create.
2. In the Space, **Files → Add file → Upload files**: upload `Dockerfile` and this `README.md` (keep the block at the top of this file as it is). The Space starts building.
3. **Settings → Variables and secrets → New secret**, two of them:
   - `GOTENBERG_API_BASIC_AUTH_USERNAME` = any user name, e.g. `folium`
   - `GOTENBERG_API_BASIC_AUTH_PASSWORD` = a long random password
   The Space restarts. (It refuses to start without both: it never runs open.)
4. Wait for **Running**. The address is `https://<your-hf-name>-<space-name>.hf.space`. Check it (Windows PowerShell):
   ```powershell
   curl.exe -u folium:YOURPASSWORD https://<your-hf-name>-<space-name>.hf.space/health
   ```
   It answers with `"status":"up"`.
5. Make the `GOTENBERG_AUTH` value, the user name and password as Base64 (PowerShell):
   ```powershell
   "Basic " + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("folium:YOURPASSWORD"))
   ```
6. In Vercel (Project → Settings → Environment Variables) add, for Production:
   - `GOTENBERG_URL` = `https://<your-hf-name>-<space-name>.hf.space` (no slash at the end)
   - `GOTENBERG_AUTH` = the whole line from step 5, starting with `Basic `
   Then **Redeploy**. The **Convert & present** button now appears on Word and PowerPoint files.

For local work put the same two lines in `.env.local`, or run your own converter: `docker run --rm -p 3000:3000 gotenberg/gotenberg:8` and use `GOTENBERG_URL=http://localhost:3000` (no `GOTENBERG_AUTH`).

## Good to know

- A free Space goes to sleep after a couple of days without visitors. Folium wakes it as soon as someone opens the app, so the first conversion usually does not wait; if it does, the row says it is starting the converter (up to a minute).
- Free CPU is slow: a 30-slide deck takes 10–30 seconds. The size limit in the app keeps it inside the time limit.
- LibreOffice draws the slides itself, so unusual fonts can shift a little, and animations and transitions are not in a PDF (you get the final look of each slide). The fonts in the Dockerfile cover Calibri, Cambria, Arial, Times and all Cyrillic.
- If the build log says `permission denied`, add `USER root` as the last line of the Dockerfile's font block and delete the `USER gotenberg` line below it; it then runs as root inside its own container.
