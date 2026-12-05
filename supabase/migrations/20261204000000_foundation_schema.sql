-- Homegirl V1 foundation schema: Pattern Library core.
--
-- Rules this schema enforces (see CLAUDE.md and the V1 spec):
--   * Idempotency: every record has a deterministic key with a unique constraint,
--     so writes are upserts and reprocessing changes nothing.
--   * Owner-only: every table carries owner_id and row-level security limits it
--     to the signed-in owner. Background jobs use narrower roles added later.
--   * Provenance: field_values records where each pattern field came from.
--   * No progress tracking: nothing here counts, schedules or checks off work.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.craft as enum ('sewing', 'knitting', 'crochet');
create type public.audience as enum ('adult', 'kids');
create type public.store_platform as enum ('own_site', 'etsy', 'ravelry', 'big4_catalog');
create type public.release_type as enum ('single', 'bundle', 'subscription_release', 'serialized_release');
create type public.acquisition_method as enum ('purchase', 'membership', 'free', 'gift');
create type public.contents_status as enum ('resolved', 'unidentified');
create type public.copy_format as enum ('pdf', 'paper');
create type public.resource_kind as enum ('pattern_pdf', 'instruction_link', 'installment', 'errata', 'revised_pdf', 'video');
create type public.source_kind as enum ('email', 'product_page', 'ravelry', 'pattern_pdf', 'seed_csv_row', 'manual');
create type public.asset_role as enum ('cover', 'line_drawing');
create type public.field_origin as enum ('source', 'inferred', 'manual');
create type public.job_status as enum ('pending', 'running', 'done', 'failed');
create type public.review_status as enum ('open', 'accepted', 'edited', 'dismissed');
create type public.review_record_kind as enum ('pattern', 'acquisition', 'resource', 'asset', 'source');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Normalizes names and titles for matching: lowercase, turn every run of
-- non-alphanumeric characters into one space, trim. Must stay deterministic,
-- and must match normalizeKey() in src/lib/keys.ts.
create or replace function public.normalize_key(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(
    btrim(regexp_replace(regexp_replace(lower(coalesce(value, '')), '[^a-z0-9]+', ' ', 'g'), '\s+', ' ', 'g')),
    ''
  );
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Every place a value came from. Key: kind + external ID (email Message-ID,
-- Ravelry library item ID, seed CSV file hash + row, normalized URL).
create table public.sources (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.source_kind not null,
  external_id text not null,
  reference text,
  raw_storage_path text,
  notes text,
  fetched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sources_key unique (owner_id, kind, external_id)
);

-- One row per company or designer.
create table public.designers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  normalized_name text generated always as (public.normalize_key(name)) stored not null,
  aliases text[] not null default '{}',
  website text,
  crafts public.craft[] not null default '{}',
  store_platform public.store_platform,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint designers_key unique (owner_id, normalized_name)
);

-- One row per independently usable design.
create table public.patterns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  craft public.craft not null,
  name text not null,
  normalized_name text generated always as (public.normalize_key(name)) stored not null,
  designer_id uuid not null references public.designers (id) on delete restrict,
  pattern_number text,
  ravelry_pattern_id bigint,
  category text,
  audience public.audience,
  size_range text,
  description text,
  product_url text,
  favorite boolean not null default false,
  -- Craft-specific fields: filled only from a source, never guessed.
  fabric_type text,          -- sewing: woven, knit
  suggested_fabrics text,    -- sewing
  yarn_weight text,          -- knitting, crochet
  yardage text,              -- knitting, crochet
  needle_sizes text,         -- knitting
  hook_sizes text,           -- crochet
  gauge text,                -- knitting, crochet
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patterns_key_name unique (owner_id, designer_id, normalized_name)
);

create unique index patterns_key_number
  on public.patterns (owner_id, designer_id, pattern_number)
  where pattern_number is not null;

create unique index patterns_key_ravelry
  on public.patterns (owner_id, ravelry_pattern_id)
  where ravelry_pattern_id is not null;

-- A sure match the model or owner confirmed, saved so the next run hits a
-- constraint instead of asking again (e.g. a variant title for a pattern).
create table public.pattern_aliases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern_id uuid not null references public.patterns (id) on delete cascade,
  designer_id uuid not null references public.designers (id) on delete cascade,
  alias text not null,
  normalized_alias text generated always as (public.normalize_key(alias)) stored not null,
  created_at timestamptz not null default now(),
  constraint pattern_aliases_key unique (owner_id, designer_id, normalized_alias)
);

-- Each item acquired, as it appeared on the receipt or release email.
create table public.acquisitions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id uuid not null references public.sources (id) on delete restrict,
  -- Order number + line when present, else normalized title + position.
  line_item_key text not null,
  title_as_bought text not null,
  release_type public.release_type not null,
  acquired_on date,
  method public.acquisition_method not null,
  collection text,           -- collection, membership or subscription name
  seller text,
  order_number text,
  price numeric(10, 2),
  currency text,
  contents_status public.contents_status not null default 'resolved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint acquisitions_key unique (owner_id, source_id, line_item_key)
);

-- The same order seen through different sources (forward, Takeout, seed CSV).
create unique index acquisitions_key_order
  on public.acquisitions (owner_id, public.normalize_key(seller), order_number, line_item_key)
  where order_number is not null and seller is not null;

-- Each format of a pattern held, tied to the acquisition that gave it.
create table public.copies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern_id uuid not null references public.patterns (id) on delete cascade,
  acquisition_id uuid not null references public.acquisitions (id) on delete cascade,
  format public.copy_format not null,
  created_at timestamptz not null default now(),
  constraint copies_key unique (pattern_id, acquisition_id, format)
);

-- Every file or link that belongs to a pattern, linked rather than copied.
create table public.resources (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern_id uuid not null references public.patterns (id) on delete cascade,
  kind public.resource_kind not null,
  title text,
  location text,
  content_hash text,
  -- Normalized URL or content hash; the deterministic identity of the resource.
  resource_key text not null,
  installment_number integer,
  version text,
  released_at timestamptz,
  replaces_id uuid references public.resources (id) on delete set null,
  source_id uuid references public.sources (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint resources_key unique (pattern_id, kind, resource_key),
  constraint resources_has_location check (location is not null or content_hash is not null)
);

-- Stored images (cover, line drawing), private to the owner.
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern_id uuid not null references public.patterns (id) on delete cascade,
  role public.asset_role not null,
  storage_path text not null,
  source_id uuid references public.sources (id) on delete set null,
  source_url text,
  content_hash text not null,
  created_at timestamptz not null default now(),
  constraint assets_key unique (pattern_id, role, content_hash)
);

-- Provenance for each field on each pattern. A manual origin means enrichment
-- must never overwrite the value; it may only propose a review item.
create table public.field_values (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern_id uuid not null references public.patterns (id) on delete cascade,
  field text not null,
  origin public.field_origin not null,
  source_id uuid references public.sources (id) on delete set null,
  confidence numeric(4, 3) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  -- Failed enrichment attempts on a blank field; enrichment stops at 3.
  failed_attempts smallint not null default 0,
  updated_at timestamptz not null default now(),
  constraint field_values_key unique (pattern_id, field)
);

-- Pipeline work, one row per source + step so a retried step lands on the same row.
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id uuid not null references public.sources (id) on delete cascade,
  step text not null,
  status public.job_status not null default 'pending',
  attempts smallint not null default 0,
  last_error text,
  run_after timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jobs_key unique (source_id, step)
);

-- Passive review queue. Keyed on the proposed value's hash so a re-run never
-- asks the same question twice.
create table public.review_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  record_kind public.review_record_kind not null,
  record_id uuid not null,
  field text not null,
  proposed_value jsonb,
  proposed_hash text not null,
  reason text,
  source_id uuid references public.sources (id) on delete set null,
  status public.review_status not null default 'open',
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint review_items_key unique (owner_id, record_kind, record_id, field, proposed_hash)
);

-- ---------------------------------------------------------------------------
-- Indexes for common reads
-- ---------------------------------------------------------------------------

create index patterns_owner_craft on public.patterns (owner_id, craft);
create index patterns_designer on public.patterns (designer_id);
create index acquisitions_source on public.acquisitions (source_id);
create index copies_acquisition on public.copies (acquisition_id);
create index resources_pattern on public.resources (pattern_id);
create index assets_pattern on public.assets (pattern_id);
create index jobs_ready on public.jobs (status, run_after);
create index review_items_open on public.review_items (owner_id) where status = 'open';

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

create trigger sources_touch before update on public.sources
  for each row execute function public.touch_updated_at();
create trigger designers_touch before update on public.designers
  for each row execute function public.touch_updated_at();
create trigger patterns_touch before update on public.patterns
  for each row execute function public.touch_updated_at();
create trigger acquisitions_touch before update on public.acquisitions
  for each row execute function public.touch_updated_at();
create trigger resources_touch before update on public.resources
  for each row execute function public.touch_updated_at();
create trigger field_values_touch before update on public.field_values
  for each row execute function public.touch_updated_at();
create trigger jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row-level security: every table is limited to its owner.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'sources', 'designers', 'patterns', 'pattern_aliases', 'acquisitions', 'copies',
    'resources', 'assets', 'field_values', 'jobs', 'review_items'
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
  end loop;
end;
$$;

-- No anonymous access to anything.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;

-- ---------------------------------------------------------------------------
-- Private image storage: objects live under <owner uuid>/..., readable only
-- by that owner. Images are never public and never republished.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pattern-images', 'pattern-images', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy pattern_images_owner_read on storage.objects
  for select to authenticated
  using (bucket_id = 'pattern-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy pattern_images_owner_write on storage.objects
  for insert to authenticated
  with check (bucket_id = 'pattern-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy pattern_images_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'pattern-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy pattern_images_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'pattern-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
