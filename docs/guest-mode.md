# Guest mode

People without an account can use a Big Screen together for up to two hours:
one screen opens a room, several phones send PDFs into it, one phone at a time
presents.

## How it works

1. Login page, "Continue as guest" (or `/guest`), then **Big Screen** or **Phone**.
2. The Big Screen opens a room: a 6-character code and a QR code. The room closes
   after 2 hours, or when the screen closes it. The screen can also lock it
   (nobody new can join).
3. Phones join with the code (or the QR code). No account. They send PDFs
   (up to 10 MB each) into the room's pool, which the screen lists.
4. A phone taps **Present**. The screen shows that PDF with the same viewer a
   signed-in Big Screen uses, and the phone becomes its remote (the same remote
   too: slides, pointer, drawing tools, slide strip).
5. **One presenter at a time.** Other phones see "Phone N is presenting" and
   cannot present until that phone ends its session. The lock also frees itself
   when the presenting phone stops answering for 60 seconds (closed tab, dead
   battery), and the screen can end any presentation.

## How it is built

Guests are **not** Supabase users, so none of the account rules (sign-in, row
level security of your tables, session policy) apply to them and nothing of
yours can be reached with a guest's key.

- A guest holds a random token (sent as `Authorization: Bearer`). Only its
  SHA-256 is stored. `app/api/guest/*` are the only way in; they call the
  `guest_*` database functions with the service role.
- `sql/007_guest_mode.sql`: three tables (`guest_sessions`,
  `guest_participants`, `guest_files`), the private bucket `guest-temp`, and
  the functions. Row level security is on with no policies and the functions
  are not executable by `anon` or `authenticated`. The rules (who may present,
  limits, the lock) live in the functions, under a lock on the room's row, so
  two phones pressing Present at once are served one after the other.
- The lock is a **lease**: the presenting phone renews it every 15 s; it runs
  out 60 s after the last renewal. Nothing has to run to release it.
- Uploads go straight from the phone to Storage through a one-time address the
  server hands out (a PDF is larger than a serverless request may be). The
  server then looks at the stored object itself (size, `%PDF-` header) before
  the file joins the pool.
- The screen and the presenting phone talk over the same Realtime channel the
  signed-in remote uses; its key is new for every presentation and only those
  two ever get it.
- `proxy.ts` lets `/guest` and `/api/guest/*` through without a sign-in.

## Limits (`lib/guest.ts`)

| | |
|---|---|
| Room lifetime | 2 hours |
| Open rooms at once | 25 |
| Phones per room | 20 |
| Files per room / per phone | 20 / 5 |
| File size | 10 MB (the bucket enforces it too) |
| Bytes per room / all rooms | 60 MB / 250 MB |

Guest files share the project's Storage quota with the lectures, so the caps
above also protect the lectures. An upload that is not finished counts as a
10 MB file, whatever size the phone declares.

## Setup

1. Run `sql/007_guest_mode.sql` in the Supabase SQL editor (rename the file if
   007 is taken in your `sql/` folder), then `sql/007_guest_mode.check.sql`. It
   prints `007 guest mode: ALL CHECKS PASSED` or names what is wrong, and leaves
   nothing behind.
2. Copy the files. No new environment variables.
3. Cleanup needs nothing new: rooms that are over are deleted (objects first,
   then rows) when a screen closes its room, when the next room opens, and by
   phase 5 of `/api/cron/maintenance`.

## Tests

`npm test` runs `tests/guest.test.mjs` (codes, file names, countdown, status
mapping).
