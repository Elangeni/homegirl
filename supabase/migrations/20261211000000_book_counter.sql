-- Book Counter: one row per book finished. The year is the owner's local calendar
-- year when the + was pressed, so each year starts at zero and earlier totals stay.
-- The id is made by the browser for each press, so a repeated request counts once.
-- No titles, authors, dates shown, goals or history: only the tally.
create table public.book_tallies (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year smallint not null check (year between 2000 and 2200),
  counted_at timestamptz not null default now()
);

create index book_tallies_year on public.book_tallies (owner_id, year);

alter table public.book_tallies enable row level security;
alter table public.book_tallies force row level security;
create policy book_tallies_owner_only on public.book_tallies for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

grant select, insert, delete on table public.book_tallies to authenticated;
revoke all on table public.book_tallies from anon;
