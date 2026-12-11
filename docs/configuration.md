# Configuration

Environment variables, database changes and limits of this deployment. Keep
real values out of the repository: set them in the settings of your hosting
provider (Vercel: Project → Settings → Environment Variables) or in a local
`.env` file that is never committed.

## Environment variables

| Variable | Used by | Required | Content |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | browser and server | yes | Address of your Supabase project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | browser and server | yes | The project's publishable (anonymous) key |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | yes | The service role key. It bypasses all row-level security: never send it to the browser and never put it in a variable whose name starts with `NEXT_PUBLIC_` |
| `CRON_SECRET` | server only | yes, for the daily cleanup | Any long random string. The maintenance cron must send `Authorization: Bearer <CRON_SECRET>` |
| `GOTENBERG_URL` | server only | for converting to PDF | Base address of the Gotenberg service, for example `https://your-gotenberg.example`. Without it the conversion is switched off |
| `GOTENBERG_AUTH` | server only | if the service has a password | The complete `Authorization` header the service expects, for example `Basic bXl1c2VyOm15cGFzc3dvcmQ=` |

The two variables starting with `NEXT_PUBLIC_` are readable by everyone who
opens the page. They may only hold the publishable key.

### Gotenberg (conversion to PDF)

The app sends `.pptx`, `.ppt`, `.doc` and `.docx` files to a
[Gotenberg](https://gotenberg.dev) service and stores the PDF it gets back. How
to run the service, which fonts it needs and how the values of the two variables
are built is described in [`deploy/gotenberg/README.md`](../deploy/gotenberg/README.md).

| Check | Result when it fails |
| --- | --- |
| `GOTENBERG_URL` is set and starts with `http://` or `https://` | The conversion is off: no checkbox in the upload toolbar, and `.doc` / `.docx` files cannot be presented |
| `GOTENBERG_AUTH` matches the user and password of the service | Conversions fail; the list shows "Could not create the PDF" |

For local development the service can run on your own computer
(`GOTENBERG_URL=http://localhost:3000`); see the README of `deploy/gotenberg`.

## Database changes

### `sql/007_files_conversion.sql` (new)

Adds three columns to the `files` table and their indexes:

| Column | Purpose |
| --- | --- |
| `converted_from` | On a PDF that the app made: the id of the document it was made from. Empty for uploaded files |
| `convert_status` | On a document: `pending`, `done` or `failed` — the result of its last conversion |
| `convert_updated_at` | When `convert_status` was last changed. A `pending` older than two minutes counts as failed |

A unique index on `converted_from` allows at most one PDF per document.

**Apply it before using the conversion.** Until then:

- the app works as before, and file lists show no PDF state;
- the conversion route answers "not ready" and records nothing;
- the server log contains `conversion state unavailable (run sql/007_files_conversion.sql)` at most once a minute.

The file was not run against a database by the author of this change. Run it in
the SQL editor of your Supabase project (SQL Editor → paste the file → Run), or
with your usual migration tool. It adds nullable columns, one CHECK constraint
and indexes: it drops nothing, deletes nothing and changes no policy. The new
columns have no default, so existing rows need no update and the change is
quick even on a large table.

After applying it, convert one document and check in the table editor that the
document's row has `convert_status = done` and that the new PDF row has
`converted_from` set to the document's id.

### SQL files that this archive does not contain

The code refers to SQL from earlier versions that is not part of the project
folder: `sql/001`, `sql/002` and `sql/006` (the RPCs `rate_limit_hit`,
`home_stats` and `storage_used`). The folder holds `003_devices.sql`,
`004_session_defaults.sql` and `005_control_sessions_align.sql` in its root
instead. Nothing in this change needs those files, but a new Supabase project
cannot be set up from this archive alone. Export the current schema of your
project before you make further changes.

## Import from a link ("Paste a link")

A signed-in user can paste a public link in the library, and the server copies
the document behind it into the folder that is open. The result is a normal
file row owned by that user. **This feature needs no environment variable and
no database change.**

| Link | What the server requests |
| --- | --- |
| `https://drive.google.com/file/d/<id>/…`, `https://drive.google.com/open?id=<id>`, `https://drive.google.com/uc?id=<id>` | `https://drive.google.com/uc?export=download&id=<id>` (with `resourcekey` when the link has one) |
| `https://docs.google.com/document/d/<id>/…` | `…/document/d/<id>/export?format=pdf` |
| `https://docs.google.com/presentation/d/<id>/…` | `…/presentation/d/<id>/export/pdf` |
| `https://1drv.ms/…`, `https://onedrive.live.com/…`, `https://*.onedrive.com/…` | `https://api.onedrive.com/v1.0/shares/u!<encoded link>/root/content` |
| `https://<tenant>.sharepoint.com/…` | The same address with `download=1` |
| `https://www.dropbox.com/…` | The same address with `dl=1` |
| Any `https://` address whose path ends in `.pdf`, `.pptx` or `.docx` | That address |

Google Sheets, Forms and Drawings, a Google Drive folder, Canva and Canvas LMS
are not fetched: the app tells the user to download the file there and upload
it. Links that are not public (the owner restricted them, or the service
answers with its sign-in page) are reported as such, and nothing is stored.

### How the server is protected (SSRF)

The pasted link is never requested as it is. For each of the at most four
requests of one download (the first and up to three redirects):

1. The address must use `https`, carry no user name or password, and use the
   standard port. After the first request it must also be on the short host
   list of its provider (`lib/import/providers.ts`); a redirect to another
   site is refused.
2. The host name is resolved once and every answer must be a public address.
   Private, loopback, link-local, reserved and cloud metadata addresses
   (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`,
   `169.254.0.0/16`, `100.64.0.0/10`, `::1`, `fc00::/7`, `fe80::/10`, the
   IPv6 forms that hide an IPv4 address, and others) are refused before any
   connection is made. The same applies to an address written directly in the
   link.
3. The connection is made to the address that was checked, never to a new
   answer of the name. A name whose answer changes between the check and the
   connection (DNS rebinding) therefore cannot reach an internal address.
4. The whole download, redirects and file included, takes at most 15 seconds
   and at most 10 MB (`MAX_UPLOAD_BYTES`). The size is counted while the file
   arrives; a wrong `Content-Length` header cannot lift the limit.

What arrives is then checked again before anything is stored: the first bytes
must be a PDF, a ZIP container or an OLE container, and a container must hold
the part that makes it a Word or PowerPoint document (`lib/import/format.ts`).
An HTML page, a text or a spreadsheet returned with status 200 is refused.

The download needs outbound internet access from the server. In a network that
only allows fixed addresses, the hosts of the table above and the hosts they
redirect to must be reachable (Google also answers from `*.googleusercontent.com`).

### What was not tested

The address forms in the table are built from the public documentation and
known behaviour of these services, and the request rules are covered by 38
unit tests in `tests/import.test.mjs` that run without a network. The download
from each service was not exercised, because this change was made without
access to the internet or to accounts of these services. Test one link of each
kind on your deployment before you rely on it (see the manual testing
checklist in the report).

## Limits

| Limit | Value | Where to change it |
| --- | --- | --- |
| Size of one file (uploaded, imported or converted) | 10 MB | Bucket setting in Supabase **and** `MAX_UPLOAD_BYTES` in `lib/limits.ts` |
| Storage per user | 5 GB | `QUOTA_BYTES` in `lib/limits.ts` and the trigger `files_quota` |
| Conversions | 30 per 5 minutes per user | `LIMITS.convert` in `lib/rate-limit.ts` |
| Imports from a link | 30 per 5 minutes per user | `LIMITS.import` in `lib/rate-limit.ts` |
| Time for one conversion | 50 seconds | `CONVERT_TIMEOUT_MS` in `lib/conversion.ts` (Gotenberg's `API_TIMEOUT` must be longer) |
| Time for one download from a link | 15 seconds | `IMPORT_TIMEOUT_MS` in `app/api/import/route.ts` |
| Redirects followed for one link | 3 | `MAX_REDIRECTS` in `app/api/import/route.ts` |
| Length of a pasted link | 2048 characters | `MAX_LINK_LENGTH` in `lib/import/providers.ts` |
| Function runtime | 60 seconds | `maxDuration` in `vercel.json` |

### Allowing larger PDFs

The `lectures` bucket limits every object to 10 MB. A PDF made from a large deck
can exceed that although the deck itself did not. The file is then reported as
"too large" and nothing is stored; the original stays usable.

To allow larger files, change both settings, or uploads will fail at one of the
two checks:

1. In the Supabase project: Storage → bucket `lectures` → raise the file size
   limit.
2. In `lib/limits.ts`: set `MAX_UPLOAD_BYTES` to the same number of bytes.

The bucket's limit cannot be read from the project files, so its current value
on your Supabase project is not known here; 10 MB is the value the code assumes.

### How a conversion runs

The conversion runs inside the request that asked for it; there is no job queue.
If that request is interrupted (the server is redeployed, the connection is
lost), the document stays "pending" for two minutes and is then shown as
failed, with a button to try again. Trying again never creates a second PDF:
when a PDF for the document already exists, it is used.

## Phase 5: thumbnails, resume, toasts, remote

- **First-page thumbnails (PDFs)**: `app/api/thumb/route.ts` hands the browser
  one signed address (2 minutes) of the file; `components/FileThumb.tsx` draws
  the first page with pdf.js. No stored path and no privileged key reach the
  browser, and the addresses are never cached (`Cache-Control: no-store`).
- **Resume at the last slide**: `app/api/control/last/route.ts` returns the last
  shown page of a file; the "Present" button starts there
  (`app/api/control/create/route.ts` reads it, `components/ControlModal.tsx`
  passes it on). The remote also saves the page while presenting (debounced,
  and every 2 minutes as a heartbeat).
- **"Show more"**: lists append in place via `app/actions/list.ts` and
  `loadMoreFiles` (lib/data.ts); paging lives in `lib/paging.ts`.
- **Toasts**: `components/Toasts.tsx` reports upload, conversion, import and
  presentation events in the three languages.
- **The QR sign-in page** re-polls with back-off when the server calls a code
  expired long before its time, so a clock skew or a database default that went
  missing cannot make it mint codes without pause.

## The app as an installable app (PWA)

**What is there**

- `app/manifest.webmanifest/route.ts` serves `/manifest.webmanifest` from the
  visitor's cookie: name, description, `lang`, the two shortcuts (Scan QR, Big
  Screen) and the app name follow the chosen language (en / ru / uz).
- Icons in `public/icons/`: `icon-192.png`, `icon-512.png`, plus
  `icon-maskable-192/512.png` (full-bleed, safe zone 80 %) and
  `apple-touch-icon.png` (180 px). All generated by `scripts/make_icons.py`.
- `theme-color` follows the theme: light `#ffffff`, dark `#0b1428`. Set inline
  before first paint (`app/layout.tsx`) and kept current by
  `components/Pwa.tsx` (`ThemeColor`), which also sets `document.lang`.
- An "Install app" button in the app shell footer (all three languages; on iOS
  it shows a hint instead, because iOS has no install prompt).

**The service worker stores nothing** (`public/sw.js`): it intercepts page
visits only, shows one offline page when the network fails, and leaves every
other request to the browser. No `caches`, no storage of any kind — a shared
or public computer never keeps a copy of a file or a page. The offline page
picks its language from the `lang` cookie, follows the dark theme, and its
policy is covered by 7 unit tests (`tests/sw.test.mjs`).

**Install steps (Chrome / Edge, desktop and Android)**: open the app over
HTTPS, sign in; "Install app" appears at the bottom of the side menu. Tap it,
confirm, and the app opens in its own window from the home screen or launcher.
iOS: open in Safari, Share → Add to Home Screen. The status bar stays light in
the dark theme on iOS (`viewport-fit=cover` is not used); there is no offline
library, only the single offline page.

## Database changes (Phase 5)

None. Phase 5 adds no columns and no tables; the thumbnail, last-slide and
"Show more" features read the existing `files` and `control_sessions` rows.
