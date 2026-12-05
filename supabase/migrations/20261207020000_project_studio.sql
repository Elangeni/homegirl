-- Project Studio: a light list of craft projects, plus shopping goals.
--
-- Projects carry no progress tracking: no counters, timers, percentages, deadlines
-- or logs. The only progress shown anywhere is a shopping goal's aggregate count.
--
-- Shopping goals are modeled apart from projects: a goal has a fixed set of slots
-- (its baseline), and each slot lists one or more projects that can satisfy it.
-- A slot earns one credit when any of its projects is completed, so completing two
-- alternatives never earns two credits, and new projects never change a baseline.

create type public.project_status as enum ('planned', 'in_progress', 'paused', 'completed');

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  craft text not null check (craft in ('sewing', 'knitting', 'crochet', 'quilting', 'leatherwork', 'other')),
  status public.project_status not null default 'planned',
  pattern_id uuid references public.patterns (id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 20000),
  image_path text,
  completed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index projects_owner_status on public.projects (owner_id, status) where archived_at is null;

create table public.shopping_goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  -- What the goal is about, e.g. which purchases it covers and what's exempt.
  rules text,
  required_slots integer not null check (required_slots > 0),
  created_at timestamptz not null default now(),
  -- A closed goal keeps its history; a new goal can be started alongside it.
  closed_at timestamptz,
  -- Deterministic key so setting up the same goal twice changes nothing.
  goal_key text not null,
  constraint shopping_goals_key unique (owner_id, goal_key)
);

create table public.goal_slots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id uuid not null references public.shopping_goals (id) on delete cascade,
  position integer not null check (position > 0),
  constraint goal_slots_key unique (goal_id, position)
);

create table public.goal_slot_projects (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slot_id uuid not null references public.goal_slots (id) on delete cascade,
  -- Restrict: a project that counts toward a goal can be archived, not deleted.
  project_id uuid not null references public.projects (id) on delete restrict,
  primary key (slot_id, project_id)
);

create index goal_slot_projects_project on public.goal_slot_projects (project_id);

create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();

-- Keep completed_at in step with the status, so reopening clears it.
create or replace function public.projects_completed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.completed_at := coalesce(new.completed_at, now());
  elsif new.status <> 'completed' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;

create trigger projects_completed before insert or update of status on public.projects
  for each row execute function public.projects_completed_at();

do $$
declare
  t text;
begin
  foreach t in array array['projects', 'shopping_goals', 'goal_slots', 'goal_slot_projects']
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

-- Sets up a goal, its slots and their projects in one transaction, so a failure never
-- leaves a partial baseline. Runs as the caller: owner_id comes from auth.uid() and
-- row-level security applies. p_slots is [[{name, craft, status}, ...], ...].
create or replace function public.create_shopping_goal(
  p_name text,
  p_rules text,
  p_required integer,
  p_key text,
  p_slots jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  goal_id uuid;
  slot jsonb;
  opt jsonb;
  slot_id uuid;
  project_id uuid;
  pos integer := 0;
begin
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) = 0 then
    raise exception 'A goal needs at least one slot.';
  end if;
  if p_required < 1 or p_required > jsonb_array_length(p_slots) then
    raise exception 'The number to complete must be between 1 and the number of slots.';
  end if;

  insert into public.shopping_goals (name, rules, required_slots, goal_key)
  values (p_name, p_rules, p_required, p_key)
  returning id into goal_id;

  for slot in select value from jsonb_array_elements(p_slots) loop
    pos := pos + 1;
    insert into public.goal_slots (goal_id, position) values (goal_id, pos) returning id into slot_id;
    for opt in select value from jsonb_array_elements(slot) loop
      insert into public.projects (name, craft, status)
      values (opt ->> 'name', opt ->> 'craft', (opt ->> 'status')::public.project_status)
      returning id into project_id;
      insert into public.goal_slot_projects (slot_id, project_id) values (slot_id, project_id);
    end loop;
  end loop;
  return goal_id;
end;
$$;

revoke all on function public.create_shopping_goal(text, text, integer, text, jsonb) from public, anon;
grant execute on function public.create_shopping_goal(text, text, integer, text, jsonb) to authenticated;
