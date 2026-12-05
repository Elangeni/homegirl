-- Model fallback readings: what Claude Haiku read from an email no deterministic
-- parser recognized. Stored against the source, keyed by purpose and prompt version,
-- so the same email is never paid for twice; token counts and cost let the app hold
-- to a monthly cap.

create table public.model_readings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id uuid not null references public.sources (id) on delete cascade,
  purpose text not null,
  prompt_version integer not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  -- The model's structured answer, as returned (before Homegirl's own checks).
  result jsonb,
  created_at timestamptz not null default now(),
  constraint model_readings_key unique (source_id, purpose, prompt_version)
);

create index model_readings_month on public.model_readings (owner_id, created_at);

alter table public.model_readings enable row level security;
alter table public.model_readings force row level security;
create policy model_readings_owner_only on public.model_readings for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on table public.model_readings to authenticated;
revoke all on table public.model_readings from anon;
