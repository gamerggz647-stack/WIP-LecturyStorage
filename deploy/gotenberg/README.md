# Gotenberg service (converts Office documents to PDF)

The app turns `.pptx`, `.ppt`, `.doc` and `.docx` files into PDFs so they can be
shown with the pen and the highlighter on the Big Screen. It does not convert
by itself: it sends the document to a [Gotenberg](https://gotenberg.dev) service,
which runs LibreOffice. This directory contains what you need to run that
service yourself.

Nothing here has been deployed. See [What was not tested](#what-was-not-tested).

## What is in this directory

| File | Purpose |
| --- | --- |
| `Dockerfile` | The official Gotenberg image plus the fonts the app relies on, and a place for your own fonts |
| `fly.toml` | Example configuration for running the service on Fly.io |
| `fonts/` | Put extra `.ttf` / `.otf` files here (see `fonts/README.md`) |

## Why the fonts matter

LibreOffice can only use fonts that are installed on the machine that converts.
When a font is missing it substitutes another one, and lines break differently:
text may overflow its box and slides may look different from the original.

| Font family | Installed by | Replaces |
| --- | --- | --- |
| Carlito | `Dockerfile` | Calibri and Cambria (default in recent PowerPoint and Word) |
| Liberation Sans, Liberation Serif, Liberation Mono | `Dockerfile` | Arial, Times New Roman, Courier New |
| Noto Sans, Noto Serif | `Dockerfile` | Fallback for many scripts, Cyrillic included |

Carlito and Liberation are metric-compatible with the fonts they replace: their
characters have the same widths, so the layout stays the same. They are free
fonts, which is why they are used instead of the Microsoft originals.

If your documents use other fonts, add their files to `fonts/` and build the
image again. Check that each font's licence allows distributing it with the image.

## Run it locally

```bash
cd deploy/gotenberg
docker build -t lecture-gotenberg .
docker run --rm -p 3000:3000 \
  -e API_ENABLE_BASIC_AUTH=true \
  -e GOTENBERG_API_BASIC_AUTH_USERNAME=myuser \
  -e GOTENBERG_API_BASIC_AUTH_PASSWORD=mypassword \
  lecture-gotenberg
```

Check that it converts:

```bash
curl -u myuser:mypassword \
  -F "files=@/path/to/lecture.pptx" \
  http://localhost:3000/forms/libreoffice/convert \
  --output lecture.pdf
head -c 5 lecture.pdf      # must print: %PDF-
```

Check which fonts the image has:

```bash
docker run --rm lecture-gotenberg fc-list : family | sort -u
```

## Run it on Fly.io (example)

Fly.io is only an example: any host that can run a Docker image and give it an
HTTPS address works.

```bash
cd deploy/gotenberg
# 1. Edit fly.toml: the app name must be unique on Fly.io.
# 2. Create the app without deploying yet.
fly launch --no-deploy
# 3. Set the password as secrets (not in fly.toml, which is committed).
fly secrets set API_ENABLE_BASIC_AUTH=true \
  GOTENBERG_API_BASIC_AUTH_USERNAME=myuser \
  GOTENBERG_API_BASIC_AUTH_PASSWORD=mypassword
# 4. Deploy and find the address.
fly deploy
fly status
```

The app and the service should be close to each other: the app downloads the
PDF from the service on every conversion. `vercel.json` places the app in
`fra1` (Frankfurt), so the example uses the `fra` region.

## Connect the app to the service

Set two environment variables on the server that runs the Next.js app (for
example in the Vercel project settings, never in a committed file):

| Variable | Value | Required |
| --- | --- | --- |
| `GOTENBERG_URL` | The base address of the service, for example `https://your-gotenberg.example` | For conversion to work |
| `GOTENBERG_AUTH` | The complete `Authorization` header, for example `Basic bXl1c2VyOm15cGFzc3dvcmQ=` | If the service asks for a password |

Build the value of `GOTENBERG_AUTH` from the same user and password you gave the
service:

```bash
printf '%s' 'myuser:mypassword' | base64
# -> bXl1c2VyOm15cGFzc3dvcmQ=   (use your own output)
# GOTENBERG_AUTH="Basic bXl1c2VyOm15cGFzc3dvcmQ="
```

Without `GOTENBERG_URL` the app works as before: the "Also create a PDF"
checkbox is not shown and `.doc` / `.docx` files cannot be presented.

## Settings that must agree

| Setting | Value | Why |
| --- | --- | --- |
| Gotenberg `API_TIMEOUT` | `60s` (in `fly.toml`; Gotenberg's default is `30s`) | The app waits up to 50 seconds for one conversion. If the service gave up earlier, the app would report a failure for decks that only needed a little longer. |
| App limit for one converted PDF | 10 MB (`MAX_UPLOAD_BYTES` in `lib/limits.ts`) | The PDF is stored in the same bucket as uploads. Raise both the bucket's limit and the constant together, see `docs/configuration.md`. |
| App rate limit | 30 conversions per 5 minutes per user (`LIMITS.convert` in `lib/rate-limit.ts`) | Each conversion is work for this service. |

## Security

- Enable the password (`API_ENABLE_BASIC_AUTH`) whenever the service is
  reachable from the internet. Without it, anyone who finds the address can make
  the machine convert files.
- The app never sends the service address or the password to the browser. Only
  the server uses them.
- The service receives only files that belong to the signed-in user who asked
  for the conversion (the app checks that before it downloads the file).

## What was not tested

These files were written without Docker, without the `fly` command and without an
account at a hosting provider. Nobody has built the image or deployed it.

- The `Dockerfile` follows the pattern in the Gotenberg documentation for custom
  fonts. Whether it builds without errors on your machine is not confirmed.
- The font package names come from the Dockerfile of the Gotenberg project. The
  image of the exact version used here was not inspected.
- `fly.toml` uses the keys of the current Fly.io documentation. It was not
  checked with `fly config validate`.
- The local check above (`curl ... --output lecture.pdf`) is the first thing to
  run after the build. If it fails, the problem is in this service, not in the app.
