-- Pattern ratings, and patterns linked to projects.
--
--   * pattern_reviews: the owner's own opinion of a pattern, one row per pattern. Every
--     part is optional. A missing rating is unrated, never zero. The overall rating is
--     what the owner chose; it's never worked out from the detailed ones.
--   * project_patterns: which patterns a project uses. A project can use several and a
--     pattern can be made many times. Only the link is stored, never the pattern's
--     details, so an edited pattern reads the same everywhere.
--   * projects.alterations: what was changed for this one make, apart from the pattern's
--     own notes.
--
-- None of this touches windows, commitments or the XP ledger.
--
-- Backward compatible: nothing is removed. projects.pattern_id stays for the version of
-- the app that still writes it; its links are copied over here, and a trigger carries
-- across anything that version saves later.

create table public.pattern_reviews (
  pattern_id uuid primary key references public.patterns (id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rating numeric(2, 1) check (rating between 1 and 5 and rating * 2 = floor(rating * 2)),
  instructions_rating numeric(2, 1) check (instructions_rating between 1 and 5 and instructions_rating * 2 = floor(instructions_rating * 2)),
  fit_rating numeric(2, 1) check (fit_rating between 1 and 5 and fit_rating * 2 = floor(fit_rating * 2)),
  techniques_rating numeric(2, 1) check (techniques_rating between 1 and 5 and techniques_rating * 2 = floor(techniques_rating * 2)),
  garment_rating numeric(2, 1) check (garment_rating between 1 and 5 and garment_rating * 2 = floor(garment_rating * 2)),
  make_again text check (make_again in ('yes', 'maybe', 'no')),
  review text check (char_length(review) <= 20000),
  future_notes text check (char_length(future_notes) <= 20000),
  alterations text check (char_length(alterations) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger pattern_reviews_touch before update on public.pattern_reviews
  for each row execute function public.touch_updated_at();

-- Its own id rather than a key of the two links: the API would read that as a second
-- route from projects to patterns, and the deployed app's queries would stop working.
create table public.project_patterns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Deleting a pattern drops the link; the project and its notes stay.
  pattern_id uuid not null references public.patterns (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  constraint project_patterns_key unique (project_id, pattern_id)
);

create index project_patterns_pattern on public.project_patterns (pattern_id);

alter table public.projects
  add column alterations text check (alterations is null or char_length(alterations) <= 20000);

-- The linked rows must be the owner's too: a foreign key alone doesn't check that.
alter table public.pattern_reviews enable row level security;
alter table public.pattern_reviews force row level security;
create policy pattern_reviews_owner_only on public.pattern_reviews for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.patterns p where p.id = pattern_id and p.owner_id = (select auth.uid()))
  );

alter table public.project_patterns enable row level security;
alter table public.project_patterns force row level security;
create policy project_patterns_owner_only on public.project_patterns for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.patterns p where p.id = pattern_id and p.owner_id = (select auth.uid()))
    and exists (select 1 from public.projects j where j.id = project_id and j.owner_id = (select auth.uid()))
  );

revoke all on table public.pattern_reviews, public.project_patterns from anon, authenticated;
grant select, insert, update, delete on table public.pattern_reviews, public.project_patterns to authenticated;

-- Carry over the pattern each project already had.
insert into public.project_patterns (owner_id, project_id, pattern_id)
select owner_id, id, pattern_id from public.projects where pattern_id is not null
on conflict (project_id, pattern_id) do nothing;

comment on column public.projects.pattern_id is
  'Superseded by project_patterns. Kept so an earlier version of the app still works; the current one neither reads nor writes it.';

-- Runs as the caller, so row-level security applies to the link too.
create or replace function public.projects_carry_pattern()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.pattern_id is not distinct from old.pattern_id then
      return null;
    end if;
    delete from public.project_patterns where project_id = new.id and pattern_id = old.pattern_id;
  end if;
  if new.pattern_id is not null then
    insert into public.project_patterns (owner_id, project_id, pattern_id)
    values (new.owner_id, new.id, new.pattern_id)
    on conflict (project_id, pattern_id) do nothing;
  end if;
  return null;
end;
$$;

create trigger projects_pattern_carry after insert or update of pattern_id on public.projects
  for each row execute function public.projects_carry_pattern();

revoke all on function public.projects_carry_pattern() from public, anon, authenticated;
