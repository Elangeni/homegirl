-- Enrichment observability: one row per enrichment batch, so the Sources page can show
-- when lookups last ran, what they found and which sites refused, without server logs.
-- Also lets a scheduled run pick up where the last one stopped (state lives in
-- field_values and assets; this table only records what happened).

create table public.enrichment_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  trigger text not null check (trigger in ('manual', 'scheduled', 'backfill')),
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  processed integer not null default 0,
  matched integer not null default 0,
  suggested integer not null default 0,
  not_found integer not null default 0,
  fields_filled integer not null default 0,
  covers integer not null default 0,
  line_drawings integer not null default 0,
  image_failures integer not null default 0,
  review_items integer not null default 0,
  remaining integer,
  -- Sites that refused this run, by enricher label, with the reason.
  blocked jsonb not null default '{}'::jsonb,
  error text
);

create index enrichment_runs_recent on public.enrichment_runs (owner_id, started_at desc);

alter table public.enrichment_runs enable row level security;
alter table public.enrichment_runs force row level security;
create policy enrichment_runs_owner_only on public.enrichment_runs for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

grant select, insert, update, delete on table public.enrichment_runs to authenticated;
revoke all on table public.enrichment_runs from anon;
