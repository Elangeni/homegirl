-- The Bookshelf: a one-way daily sync from the owner's Google Sheet. Additive only.
--
--   * book_sheets: which sheet is synced, how its columns are read, and how the last run went.
--   * book_sheet_rows: which book and reading each row of the sheet became, and the values
--     the sheet last gave (base). A field that no longer matches its base was changed in
--     The Bookshelf, and the owner's change wins.
--
-- The sheet itself is only ever read. Nothing here deletes a book or a reading.

create table public.book_sheets (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  spreadsheet_id text not null check (spreadsheet_id ~ '^[A-Za-z0-9_-]{20,200}$'),
  title text not null check (char_length(title) <= 500),
  -- The page the columns were set up from. If it's named for a year, every page named for a
  -- year is synced, including ones added later.
  tab_id bigint not null,
  tab_name text not null check (char_length(tab_name) <= 500),
  -- { headerRow, columns: { name: target }, ratingScale, dateOrder, defaultStatus, statusWords, keepRepeats }
  settings jsonb not null,
  -- Set while a run is going, so the daily run and the button can't overlap.
  running_since timestamptz,
  last_run_at timestamptz,
  last_status text check (last_status in ('done', 'partial', 'failed')),
  last_report jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.book_sheet_rows (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  spreadsheet_id text not null,
  -- Normalized title and author, plus a number when the sheet lists a book more than once.
  row_key text not null check (char_length(row_key) <= 1200),
  -- Where the row was last seen.
  page text not null check (char_length(page) <= 500),
  row_number integer not null,
  -- Emptied when the owner deletes the book or reading; the row then stays out.
  book_id uuid,
  reading_id uuid,
  base jsonb not null,
  -- The row's cells, word for word.
  raw jsonb not null,
  message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, spreadsheet_id, row_key),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete set null (book_id),
  foreign key (owner_id, reading_id) references public.readings (owner_id, id) on delete set null (reading_id)
);
create index book_sheet_rows_book on public.book_sheet_rows (book_id);
create unique index book_sheet_rows_reading on public.book_sheet_rows (reading_id) where reading_id is not null;

do $$
declare
  t text;
begin
  foreach t in array array['book_sheets', 'book_sheet_rows']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (owner_id = (select auth.uid()))
         with check (owner_id = (select auth.uid()))',
      t || '_owner_only', t
    );
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end;
$$;
