-- Browsing preferences (library view, image mode, sort), stored per owner so they
-- follow you between the Pi, phone and laptop. Small keyed values; never personal data.

create table public.preferences (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_.]{0,63}$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, key)
);

create trigger preferences_touch before update on public.preferences
  for each row execute function public.touch_updated_at();

alter table public.preferences enable row level security;
alter table public.preferences force row level security;
create policy preferences_owner_only on public.preferences for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

grant select, insert, update, delete on table public.preferences to authenticated;
revoke all on table public.preferences from anon;
