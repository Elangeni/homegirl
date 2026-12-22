-- The Bookshelf: a personal reading library. Additive only; no existing table changes.
--
-- How it's put together:
--   * books holds what a book IS (metadata). readings holds each time it was READ, so a
--     reread never overwrites an earlier rating, review or date.
--   * Being on the to-be-read list, being read, being owned and being borrowed are
--     separate facts in separate tables; none implies another.
--   * Dates may be partial ('2024', '2024-03', '2024-03-09'): a book finished "sometime in
--     2019" is recorded as exactly that, never as a made-up day.
--   * Every link between tables carries owner_id, so a row can only ever point at another
--     row with the same owner. Row-level security then limits both to the signed-in owner.
--   * No XP, streaks, goals or deadlines for reading, here or anywhere.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create domain public.partial_date as text
  check (value ~ '^[0-9]{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?$');

create type public.reading_status as enum ('reading', 'paused', 'finished', 'dnf');
create type public.reading_format as enum ('physical', 'ebook', 'audiobook');
create type public.access_kind as enum (
  'physical', 'ebook', 'audiobook', 'library', 'kindle_unlimited', 'subscription', 'borrowed', 'other'
);
create type public.term_kind as enum ('genre', 'subgenre', 'trope', 'mood', 'positive', 'negative', 'dnf_reason');

-- ---------------------------------------------------------------------------
-- Books, authors, categories
-- ---------------------------------------------------------------------------

create table public.books (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 500),
  subtitle text check (char_length(subtitle) <= 500),
  description text check (char_length(description) <= 20000),
  isbn text check (isbn ~ '^([0-9]{9}[0-9X]|[0-9]{13})$'),
  published public.partial_date,
  page_count integer check (page_count between 1 and 100000),
  cover_path text,
  -- [{ "label": "...", "url": "https://..." }]
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),
  -- Where the metadata came from, e.g. 'openlibrary' + '/works/OL17363125W'.
  provider text,
  provider_key text,
  refreshed_at timestamptz,
  -- Fields set by hand (clearing one counts). A metadata refresh never touches these.
  manual_fields text[] not null default '{}',
  -- Normalized title + first author, for spotting duplicates. Not unique: two editions
  -- or two books that share a name are allowed once the owner says so.
  match_key text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);
create index books_match on public.books (owner_id, match_key);
create index books_isbn on public.books (owner_id, isbn) where isbn is not null;

create table public.authors (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  name_key text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, name_key),
  unique (owner_id, id)
);

create table public.book_authors (
  owner_id uuid not null default auth.uid(),
  book_id uuid not null,
  author_id uuid not null,
  position smallint not null default 1,
  primary key (book_id, author_id),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade,
  foreign key (owner_id, author_id) references public.authors (owner_id, id) on delete cascade
);
create index book_authors_author on public.book_authors (author_id);

-- One vocabulary for genres, subgenres, tropes, moods, what worked, what didn't, and why
-- a book was put down. aspect groups experience tags for the reading fingerprint.
create table public.book_terms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.term_kind not null,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  name_key text not null,
  aspect text check (aspect in ('pacing', 'characters', 'world', 'magic', 'romance', 'plot', 'prose', 'feeling')),
  created_at timestamptz not null default now(),
  unique (owner_id, kind, name_key),
  unique (owner_id, id)
);

create table public.book_term_links (
  owner_id uuid not null default auth.uid(),
  book_id uuid not null,
  term_id uuid not null,
  is_primary boolean not null default false,
  primary key (book_id, term_id),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade,
  foreign key (owner_id, term_id) references public.book_terms (owner_id, id) on delete cascade
);
create index book_term_links_term on public.book_term_links (term_id);
create unique index book_term_links_primary on public.book_term_links (book_id) where is_primary;

-- ---------------------------------------------------------------------------
-- To be read: a list, not a backlog. No dates, no deadlines.
-- ---------------------------------------------------------------------------

create table public.tbr_entries (
  book_id uuid primary key,
  owner_id uuid not null default auth.uid(),
  position double precision not null default 0,
  added_at timestamptz not null default now(),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade
);
create index tbr_entries_order on public.tbr_entries (owner_id, position);

-- ---------------------------------------------------------------------------
-- Subscriptions (before readings and access, which refer to them)
-- ---------------------------------------------------------------------------

create table public.reading_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  started_on date not null,
  billing_months smallint not null default 1 check (billing_months between 1 and 36),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  -- Blank: worked out from the start date and billing frequency.
  renews_on date,
  canceled_on date,
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (canceled_on is null or canceled_on >= started_on),
  unique (owner_id, id)
);

-- The price from a date on, until the next row. A promotion is a row that ends when the
-- regular price's row begins; its charge may cover a different number of months
-- (e.g. 0.99 for three months).
create table public.subscription_prices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  subscription_id uuid not null,
  starts_on date not null,
  amount numeric(8, 2) not null check (amount >= 0),
  covers_months smallint check (covers_months between 1 and 36),
  promotional boolean not null default false,
  created_at timestamptz not null default now(),
  unique (subscription_id, starts_on),
  foreign key (owner_id, subscription_id) references public.reading_subscriptions (owner_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Reading history
-- ---------------------------------------------------------------------------

create table public.readings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  book_id uuid not null,
  status public.reading_status not null,
  started_on public.partial_date,
  -- Finished, or put down for good.
  ended_on public.partial_date,
  progress integer check (progress >= 0),
  progress_unit text check (progress_unit in ('page', 'percent')),
  rating numeric(2, 1) check (rating between 0.5 and 5 and rating * 2 = floor(rating * 2)),
  -- Kept exactly as written.
  review text check (char_length(review) <= 100000),
  notes text check (char_length(notes) <= 100000),
  format public.reading_format,
  source public.access_kind,
  subscription_id uuid,
  -- Did not finish. feeling separates "I disliked it" from "not for me right now".
  dnf_where text check (char_length(dnf_where) <= 500),
  dnf_feeling text check (dnf_feeling in ('disliked', 'not_in_mood')),
  dnf_revisit text check (dnf_revisit in ('yes', 'maybe', 'no')),
  -- Set for imported rows, so importing the same spreadsheet again adds nothing.
  import_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((progress is null) = (progress_unit is null)),
  check (progress_unit is distinct from 'percent' or progress <= 100),
  check (ended_on is null or status in ('finished', 'dnf')),
  unique (owner_id, id),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade,
  foreign key (owner_id, subscription_id) references public.reading_subscriptions (owner_id, id)
    on delete set null (subscription_id)
);
create index readings_book on public.readings (book_id);
create index readings_ended on public.readings (owner_id, ended_on);
-- One open read of a book at a time, so a double tap can't start it twice.
create unique index readings_one_open on public.readings (book_id) where status in ('reading', 'paused');
create unique index readings_import on public.readings (owner_id, import_key) where import_key is not null;

create table public.reading_term_links (
  owner_id uuid not null default auth.uid(),
  reading_id uuid not null,
  term_id uuid not null,
  primary key (reading_id, term_id),
  foreign key (owner_id, reading_id) references public.readings (owner_id, id) on delete cascade,
  foreign key (owner_id, term_id) references public.book_terms (owner_id, id) on delete cascade
);
create index reading_term_links_term on public.reading_term_links (term_id);

create table public.book_quotes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  book_id uuid not null,
  reading_id uuid,
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  location text check (char_length(location) <= 200),
  created_at timestamptz not null default now(),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade,
  foreign key (owner_id, reading_id) references public.readings (owner_id, id) on delete set null (reading_id)
);
create index book_quotes_book on public.book_quotes (book_id);

-- ---------------------------------------------------------------------------
-- Series
-- ---------------------------------------------------------------------------

create table public.series (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 300),
  name_key text not null,
  description text check (char_length(description) <= 20000),
  cover_path text,
  publication text not null default 'unknown' check (publication in ('ongoing', 'complete', 'hiatus', 'unknown')),
  -- Blank: worked out from what's been read.
  status_choice text check (status_choice in ('want_to_start', 'in_progress', 'caught_up', 'completed', 'on_hold', 'abandoned')),
  notes text check (char_length(notes) <= 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name_key),
  unique (owner_id, id)
);

create table public.series_authors (
  owner_id uuid not null default auth.uid(),
  series_id uuid not null,
  author_id uuid not null,
  position smallint not null default 1,
  primary key (series_id, author_id),
  foreign key (owner_id, series_id) references public.series (owner_id, id) on delete cascade,
  foreign key (owner_id, author_id) references public.authors (owner_id, id) on delete cascade
);

-- An installment is either a book in the library or just a title known to exist
-- (not added yet, or not out yet).
create table public.series_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  series_id uuid not null,
  book_id uuid,
  title text check (char_length(btrim(title)) between 1 and 500),
  number numeric(6, 2),
  kind text not null default 'main' check (kind in ('main', 'novella', 'side_story')),
  release_date public.partial_date,
  -- 'manual', or the provider that stated it. Refreshes never change manual rows.
  origin text not null default 'manual',
  created_at timestamptz not null default now(),
  check (book_id is not null or title is not null),
  unique (series_id, book_id),
  foreign key (owner_id, series_id) references public.series (owner_id, id) on delete cascade,
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade
);
create index series_entries_book on public.series_entries (book_id);

-- ---------------------------------------------------------------------------
-- Access: copies, loans and holds
-- ---------------------------------------------------------------------------

create table public.book_access (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  book_id uuid not null,
  kind public.access_kind not null,
  format public.reading_format,
  -- Library, lending service, or the person it's from.
  provider text check (char_length(provider) <= 200),
  subscription_id uuid,
  borrowed_on date,
  due_on date,
  returned_on date,
  renewals smallint not null default 0 check (renewals between 0 and 100),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_on is null or borrowed_on is null or due_on >= borrowed_on),
  unique (owner_id, id),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade,
  foreign key (owner_id, subscription_id) references public.reading_subscriptions (owner_id, id)
    on delete set null (subscription_id)
);
create index book_access_book on public.book_access (book_id);
create index book_access_due on public.book_access (owner_id, due_on) where returned_on is null and due_on is not null;

create table public.book_holds (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  book_id uuid not null,
  library text check (char_length(library) <= 200),
  format public.reading_format,
  placed_on date,
  estimated_on date,
  claim_by date,
  status text not null default 'waiting' check (status in ('waiting', 'ready', 'claimed', 'canceled', 'expired')),
  notes text check (char_length(notes) <= 5000),
  -- The loan it became.
  access_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade,
  foreign key (owner_id, access_id) references public.book_access (owner_id, id) on delete set null (access_id)
);
create index book_holds_book on public.book_holds (book_id);

-- ---------------------------------------------------------------------------
-- Book clubs: the owner's own notes about clubs they're in. No accounts, no messaging.
-- ---------------------------------------------------------------------------

create table public.book_clubs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  description text check (char_length(description) <= 5000),
  cadence text check (char_length(cadence) <= 200),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.club_selections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  club_id uuid not null,
  book_id uuid not null,
  state text not null default 'upcoming' check (state in ('upcoming', 'current', 'past')),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (club_id, book_id),
  unique (owner_id, id),
  foreign key (owner_id, club_id) references public.book_clubs (owner_id, id) on delete cascade,
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete cascade
);
create unique index club_selections_one_current on public.club_selections (club_id) where state = 'current';
create index club_selections_book on public.club_selections (book_id);

create table public.club_meetings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  club_id uuid not null,
  selection_id uuid,
  meets_on date not null,
  meets_at time,
  link text check (link ~* '^https?://' and char_length(link) <= 2000),
  location text check (char_length(location) <= 300),
  created_at timestamptz not null default now(),
  foreign key (owner_id, club_id) references public.book_clubs (owner_id, id) on delete cascade,
  foreign key (owner_id, selection_id) references public.club_selections (owner_id, id) on delete set null (selection_id)
);
create index club_meetings_date on public.club_meetings (owner_id, meets_on);

create table public.club_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  club_id uuid not null,
  selection_id uuid,
  kind text not null default 'thought' check (kind in ('question', 'quote', 'thought')),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  created_at timestamptz not null default now(),
  foreign key (owner_id, club_id) references public.book_clubs (owner_id, id) on delete cascade,
  foreign key (owner_id, selection_id) references public.club_selections (owner_id, id) on delete cascade
);
create index club_notes_club on public.club_notes (club_id);

-- ---------------------------------------------------------------------------
-- Import record: every spreadsheet row as it arrived, and what became of it
-- ---------------------------------------------------------------------------

create table public.book_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  file_name text not null check (char_length(file_name) <= 300),
  mapping jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.book_import_rows (
  owner_id uuid not null default auth.uid(),
  import_id uuid not null,
  row_number integer not null,
  outcome text not null check (outcome in ('imported', 'skipped', 'failed')),
  message text,
  raw jsonb not null,
  book_id uuid,
  primary key (import_id, row_number),
  foreign key (owner_id, import_id) references public.book_imports (owner_id, id) on delete cascade,
  foreign key (owner_id, book_id) references public.books (owner_id, id) on delete set null (book_id)
);

-- ---------------------------------------------------------------------------
-- Discovery, the fingerprint, and the metadata cache
-- ---------------------------------------------------------------------------

-- Covers shown in "Judge a Book by Its Cover". item_key is 'book:<uuid>' for the owner's
-- own books, or 'openlibrary:/works/...'. payload holds what a reveal shows.
create table public.discovery_picks (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_key text not null check (char_length(item_key) <= 200),
  state text not null default 'shown' check (state in ('shown', 'saved', 'dismissed', 'added')),
  revealed boolean not null default false,
  payload jsonb not null default '{}',
  shown_at timestamptz not null default now(),
  primary key (owner_id, item_key)
);

-- What the owner said about a pattern in the fingerprint, measured or written by the model.
create table public.fingerprint_feedback (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  claim_key text not null check (char_length(claim_key) <= 200),
  claim text not null check (char_length(claim) <= 2000),
  verdict text not null check (verdict in ('dismissed', 'corrected')),
  correction text check (char_length(correction) <= 2000),
  created_at timestamptz not null default now(),
  primary key (owner_id, claim_key)
);

-- One model synthesis per exact input, so the same history is never paid for twice.
create table public.reading_syntheses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  input_hash text not null,
  prompt_version smallint not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  -- Null when the model gave nothing usable; the call was still paid for.
  result jsonb,
  created_at timestamptz not null default now()
);
create index reading_syntheses_input on public.reading_syntheses (owner_id, input_hash, prompt_version);

create table public.book_lookups (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lookup_key text not null check (char_length(lookup_key) <= 600),
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (owner_id, lookup_key)
);
create index book_lookups_fetched on public.book_lookups (owner_id, fetched_at);

-- ---------------------------------------------------------------------------
-- Timestamps, access, isolation
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['books', 'reading_subscriptions', 'readings', 'series', 'book_access', 'book_holds', 'book_clubs']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
  end loop;

  foreach t in array array[
    'books', 'authors', 'book_authors', 'book_terms', 'book_term_links', 'tbr_entries',
    'reading_subscriptions', 'subscription_prices', 'readings', 'reading_term_links', 'book_quotes',
    'series', 'series_authors', 'series_entries', 'book_access', 'book_holds',
    'book_clubs', 'club_selections', 'club_meetings', 'club_notes',
    'book_imports', 'book_import_rows',
    'discovery_picks', 'fingerprint_feedback', 'reading_syntheses', 'book_lookups'
  ]
  loop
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

-- ---------------------------------------------------------------------------
-- Writes that touch several tables run in one transaction. All are security invoker:
-- owner_id comes from auth.uid() and row-level security applies.
-- ---------------------------------------------------------------------------

-- Find or make a category by name; returns its id.
create or replace function public.shelf_term(p_kind public.term_kind, p_name text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  k text := coalesce(public.normalize_key(p_name), lower(btrim(p_name)));
  found uuid;
begin
  if coalesce(btrim(p_name), '') = '' then return null; end if;
  insert into public.book_terms (kind, name, name_key) values (p_kind, btrim(p_name), k)
  on conflict (owner_id, kind, name_key) do nothing;
  select id into found from public.book_terms where kind = p_kind and name_key = k;
  return found;
end;
$$;

create or replace function public.shelf_author(p_name text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  -- Names with no a-z or 0-9 (e.g. 村上春樹) keep themselves as the key.
  k text := coalesce(public.normalize_key(p_name), lower(btrim(p_name)));
  found uuid;
begin
  if coalesce(btrim(p_name), '') = '' then return null; end if;
  insert into public.authors (name, name_key) values (btrim(p_name), k)
  on conflict (owner_id, name_key) do nothing;
  select id into found from public.authors where name_key = k;
  return found;
end;
$$;

-- Creates or updates a book from a JSON object. Only the keys present are changed.
--   id, title, subtitle, description, isbn, published, page_count, cover_path, links,
--   provider, provider_key, refreshed_at, manual_fields, match_key
--   authors: ["name", ...]          (replaces)
--   terms: { genre: [...], subgenre: [...], trope: [...], mood: [...] } (replaces each kind given)
--   primary_genre: "name" | null
--   series: [{ name, number, kind }] (replaces)
--   tbr: true | false
create or replace function public.shelf_save_book(p jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  b uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid());
  item jsonb;
  v text;
  k text;
  t uuid;
  s uuid;
  keep uuid[];
  pos integer := 0;
begin
  if exists (select 1 from public.books where id = b) then
    update public.books set
      title = case when p ? 'title' then btrim(p ->> 'title') else title end,
      subtitle = case when p ? 'subtitle' then p ->> 'subtitle' else subtitle end,
      description = case when p ? 'description' then p ->> 'description' else description end,
      isbn = case when p ? 'isbn' then p ->> 'isbn' else isbn end,
      published = case when p ? 'published' then p ->> 'published' else published end,
      page_count = case when p ? 'page_count' then (p ->> 'page_count')::integer else page_count end,
      cover_path = case when p ? 'cover_path' then p ->> 'cover_path' else cover_path end,
      links = case when p ? 'links' then p -> 'links' else links end,
      provider = case when p ? 'provider' then p ->> 'provider' else provider end,
      provider_key = case when p ? 'provider_key' then p ->> 'provider_key' else provider_key end,
      refreshed_at = case when p ? 'refreshed_at' then (p ->> 'refreshed_at')::timestamptz else refreshed_at end,
      manual_fields = case when p ? 'manual_fields'
        then array(select jsonb_array_elements_text(p -> 'manual_fields')) else manual_fields end,
      match_key = case when p ? 'match_key' then p ->> 'match_key' else match_key end
    where id = b;
  else
    insert into public.books (id, title, subtitle, description, isbn, published, page_count, cover_path, links,
                              provider, provider_key, refreshed_at, manual_fields, match_key)
    values (b, btrim(p ->> 'title'), p ->> 'subtitle', p ->> 'description', p ->> 'isbn', p ->> 'published',
            (p ->> 'page_count')::integer, p ->> 'cover_path', coalesce(p -> 'links', '[]'),
            p ->> 'provider', p ->> 'provider_key', (p ->> 'refreshed_at')::timestamptz,
            array(select jsonb_array_elements_text(coalesce(p -> 'manual_fields', '[]'))),
            coalesce(p ->> 'match_key', ''));
  end if;

  if p ? 'authors' then
    delete from public.book_authors where book_id = b;
    for v in select value from jsonb_array_elements_text(p -> 'authors') loop
      pos := pos + 1;
      t := public.shelf_author(v);
      if t is not null then
        insert into public.book_authors (book_id, author_id, position) values (b, t, pos) on conflict do nothing;
      end if;
    end loop;
  end if;

  if p ? 'terms' then
    for k in select jsonb_object_keys(p -> 'terms') loop
      keep := '{}';
      for v in select value from jsonb_array_elements_text(p -> 'terms' -> k) loop
        t := public.shelf_term(k::public.term_kind, v);
        if t is not null then
          keep := keep || t;
          insert into public.book_term_links (book_id, term_id) values (b, t) on conflict do nothing;
        end if;
      end loop;
      delete from public.book_term_links l using public.book_terms bt
      where l.book_id = b and bt.id = l.term_id and bt.kind = k::public.term_kind and not (l.term_id = any (keep));
    end loop;
  end if;

  if p ? 'primary_genre' then
    update public.book_term_links set is_primary = false where book_id = b and is_primary;
    t := public.shelf_term('genre', p ->> 'primary_genre');
    if t is not null then
      insert into public.book_term_links (book_id, term_id, is_primary) values (b, t, true)
      on conflict (book_id, term_id) do update set is_primary = true;
    end if;
  end if;

  if p ? 'series' then
    keep := '{}';
    for item in select value from jsonb_array_elements(p -> 'series') loop
      if coalesce(btrim(item ->> 'name'), '') = '' then continue; end if;
      k := coalesce(public.normalize_key(item ->> 'name'), lower(btrim(item ->> 'name')));
      insert into public.series (name, name_key) values (btrim(item ->> 'name'), k)
      on conflict (owner_id, name_key) do nothing;
      select id into s from public.series where name_key = k;
      keep := keep || s;
      -- A listed-but-not-owned installment with this title becomes this book.
      if not exists (select 1 from public.series_entries where series_id = s and book_id = b) then
        update public.series_entries set book_id = b
        where id = (
          select e.id from public.series_entries e join public.books bk on bk.id = b
          where e.series_id = s and e.book_id is null
            and public.normalize_key(e.title) = public.normalize_key(bk.title)
          limit 1
        );
      end if;
      insert into public.series_entries (series_id, book_id, number, kind)
      values (s, b, (item ->> 'number')::numeric, coalesce(item ->> 'kind', 'main'))
      on conflict (series_id, book_id) do update set
        number = case when item ? 'number' then excluded.number else public.series_entries.number end,
        kind = case when item ? 'kind' then excluded.kind else public.series_entries.kind end;
    end loop;
    delete from public.series_entries where book_id = b and not (series_id = any (keep));
  end if;

  if p ? 'tbr' then
    if (p ->> 'tbr')::boolean then
      insert into public.tbr_entries (book_id, position)
      values (b, coalesce((select max(position) from public.tbr_entries), 0) + 1)
      on conflict (book_id) do nothing;
    else
      delete from public.tbr_entries where book_id = b;
    end if;
  end if;
  return b;
end;
$$;

-- Creates or updates one reading of a book. Only the keys present are changed.
--   id, book_id, status, started_on, ended_on, progress, progress_unit, rating, review, notes,
--   format, source, subscription_id, dnf_where, dnf_feeling, dnf_revisit, import_key
--   terms: { positive: [...], negative: [...], dnf_reason: [...] } (replaces each kind given)
-- Beginning or finishing a book takes it off the to-be-read list. Editing doesn't.
create or replace function public.shelf_save_reading(p jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  r uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid());
  old_status public.reading_status;
  book uuid;
  k text;
  v text;
  t uuid;
  keep uuid[];
begin
  select status, book_id into old_status, book from public.readings where id = r;
  if old_status is not null then
    update public.readings set
      status = case when p ? 'status' then (p ->> 'status')::public.reading_status else status end,
      started_on = case when p ? 'started_on' then p ->> 'started_on' else started_on end,
      ended_on = case when p ? 'ended_on' then p ->> 'ended_on' else ended_on end,
      progress = case when p ? 'progress' then (p ->> 'progress')::integer else progress end,
      progress_unit = case when p ? 'progress_unit' then p ->> 'progress_unit' else progress_unit end,
      rating = case when p ? 'rating' then (p ->> 'rating')::numeric else rating end,
      review = case when p ? 'review' then p ->> 'review' else review end,
      notes = case when p ? 'notes' then p ->> 'notes' else notes end,
      format = case when p ? 'format' then (p ->> 'format')::public.reading_format else format end,
      source = case when p ? 'source' then (p ->> 'source')::public.access_kind else source end,
      subscription_id = case when p ? 'subscription_id' then (p ->> 'subscription_id')::uuid else subscription_id end,
      dnf_where = case when p ? 'dnf_where' then p ->> 'dnf_where' else dnf_where end,
      dnf_feeling = case when p ? 'dnf_feeling' then p ->> 'dnf_feeling' else dnf_feeling end,
      dnf_revisit = case when p ? 'dnf_revisit' then p ->> 'dnf_revisit' else dnf_revisit end
    where id = r;
  else
    book := (p ->> 'book_id')::uuid;
    insert into public.readings (id, book_id, status, started_on, ended_on, progress, progress_unit, rating, review,
                                 notes, format, source, subscription_id, dnf_where, dnf_feeling, dnf_revisit, import_key)
    values (r, book, (p ->> 'status')::public.reading_status, p ->> 'started_on', p ->> 'ended_on',
            (p ->> 'progress')::integer, p ->> 'progress_unit', (p ->> 'rating')::numeric, p ->> 'review',
            p ->> 'notes', (p ->> 'format')::public.reading_format, (p ->> 'source')::public.access_kind,
            (p ->> 'subscription_id')::uuid, p ->> 'dnf_where', p ->> 'dnf_feeling', p ->> 'dnf_revisit',
            p ->> 'import_key');
    delete from public.tbr_entries where book_id = book;
  end if;

  if p ? 'terms' then
    for k in select jsonb_object_keys(p -> 'terms') loop
      keep := '{}';
      for v in select value from jsonb_array_elements_text(p -> 'terms' -> k) loop
        t := public.shelf_term(k::public.term_kind, v);
        if t is not null then
          keep := keep || t;
          insert into public.reading_term_links (reading_id, term_id) values (r, t) on conflict do nothing;
        end if;
      end loop;
      delete from public.reading_term_links l using public.book_terms bt
      where l.reading_id = r and bt.id = l.term_id and bt.kind = k::public.term_kind and not (l.term_id = any (keep));
    end loop;
  end if;
  return r;
end;
$$;

-- Puts the to-be-read list in the given order. Books not named keep their place after them.
create or replace function public.shelf_order_tbr(p_books uuid[])
returns void
language sql
set search_path = ''
as $$
  update public.tbr_entries e set position = o.place
  from (
    select t.book_id, row_number() over (order by array_position(p_books, t.book_id) nulls last, t.position, t.added_at) as place
    from public.tbr_entries t
  ) o
  where o.book_id = e.book_id;
$$;

-- Renames a category. If the new name already exists, the two are merged.
create or replace function public.shelf_rename_term(p_term uuid, p_name text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  old public.book_terms;
  k text := coalesce(public.normalize_key(p_name), lower(btrim(p_name)));
  target uuid;
  moving uuid[];
begin
  select * into old from public.book_terms where id = p_term;
  if old.id is null then raise exception 'That tag doesn''t exist.' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Give the tag a name.' using errcode = 'P0001'; end if;
  select id into target from public.book_terms where kind = old.kind and name_key = k and id <> p_term;
  if target is null then
    update public.book_terms set name = btrim(p_name), name_key = k where id = p_term;
    return p_term;
  end if;
  insert into public.reading_term_links (reading_id, term_id)
    select reading_id, target from public.reading_term_links where term_id = p_term on conflict do nothing;
  insert into public.book_term_links (book_id, term_id)
    select book_id, target from public.book_term_links where term_id = p_term on conflict do nothing;
  -- Move "primary" over only after the old link lets go of it (one primary per book).
  moving := array(select book_id from public.book_term_links where term_id = p_term and is_primary);
  delete from public.book_terms where id = p_term;
  update public.book_term_links set is_primary = true
    where term_id = target and book_id = any (moving);
  return target;
end;
$$;

-- Makes one selection the club's current book; the previous one moves to "past".
create or replace function public.shelf_set_current_selection(p_selection uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  c uuid;
begin
  select club_id into c from public.club_selections where id = p_selection;
  if c is null then raise exception 'That selection doesn''t exist.' using errcode = 'P0001'; end if;
  update public.club_selections set state = 'past' where club_id = c and state = 'current' and id <> p_selection;
  update public.club_selections set state = 'current' where id = p_selection;
end;
$$;

-- Turns a hold into a loan, once.
create or replace function public.shelf_claim_hold(p_hold uuid, p_borrowed date, p_due date)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  h public.book_holds;
  loan uuid;
begin
  select * into h from public.book_holds where id = p_hold for update;
  if h.id is null then raise exception 'That hold doesn''t exist.' using errcode = 'P0001'; end if;
  if h.access_id is not null then return h.access_id; end if;
  insert into public.book_access (book_id, kind, format, provider, borrowed_on, due_on)
  values (h.book_id, 'library', h.format, h.library, p_borrowed, p_due)
  returning id into loan;
  update public.book_holds set status = 'claimed', access_id = loan where id = p_hold;
  return loan;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'shelf_term(public.term_kind, text)', 'shelf_author(text)', 'shelf_save_book(jsonb)', 'shelf_save_reading(jsonb)',
    'shelf_order_tbr(uuid[])', 'shelf_rename_term(uuid, text)', 'shelf_set_current_selection(uuid)',
    'shelf_claim_hold(uuid, date, date)'
  ]
  loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Private cover storage: objects live under <owner uuid>/..., for that owner only.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('book-covers', 'book-covers', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy book_covers_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'book-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy book_covers_owner_write on storage.objects for insert to authenticated
  with check (bucket_id = 'book-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy book_covers_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'book-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy book_covers_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'book-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
