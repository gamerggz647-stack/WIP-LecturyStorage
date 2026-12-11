-- 007_files_conversion.sql
-- "Convert to PDF": a PDF made from an uploaded Office document is a normal
-- row in `files`, so it takes part in the quota, the trash, the purge job,
-- starring and the orphan-object cleanup exactly like an uploaded PDF.
--
-- This migration only ADDS nullable columns, a CHECK constraint and indexes.
-- It drops nothing, deletes nothing and changes no policy, so it is safe to
-- re-run and safe to skip until you want the feature (the application keeps
-- working without it; see docs/configuration.md).
--
-- NOT applied automatically. Review it, then run it in the Supabase SQL editor.
--
--   converted_from      the `files.id` of the Office document this PDF was made
--                       from (NULL for every other file)
--   convert_status      on the SOURCE document: how its last conversion went
--                         NULL      never converted (or the PDF was deleted)
--                         'pending' a conversion is running
--                         'done'    a PDF exists
--                         'failed'  the last attempt failed; the user can retry
--   convert_updated_at  when convert_status was last written; a 'pending'
--                       older than two minutes belongs to a request that died
--                       (timeout, deploy) and is shown as failed

-- ---------------------------------------------------------------------------
-- 1) Columns (nullable: existing rows need no backfill)
-- ---------------------------------------------------------------------------
alter table public.files
  add column if not exists converted_from uuid references public.files (id) on delete set null;

alter table public.files
  add column if not exists convert_status text;

alter table public.files
  add column if not exists convert_updated_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2) Only the three states above (plus NULL)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'files_convert_status_check'
      and conrelid = 'public.files'::regclass
  ) then
    alter table public.files
      add constraint files_convert_status_check
      check (convert_status is null or convert_status in ('pending', 'done', 'failed'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Indexes
-- ---------------------------------------------------------------------------
-- "Does this document have a PDF?" and "which document made this PDF?"
create index if not exists files_converted_from_idx
  on public.files (converted_from)
  where converted_from is not null;

-- One PDF per source document. Two requests that convert the same file at the
-- same time (a double tap, a retry while the first is still running) cannot
-- both insert: the second one notices the existing row and reports it instead.
-- The partial condition keeps the index small; it covers trashed PDFs too, so
-- a retry does not create a second PDF next to one that is in the trash.
create unique index if not exists files_converted_from_uniq
  on public.files (converted_from)
  where converted_from is not null;

-- Finding documents whose conversion is running or failed (list views).
create index if not exists files_convert_status_idx
  on public.files (convert_updated_at)
  where convert_status is not null;
