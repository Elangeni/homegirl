-- Project Studio: windows that can be edited while they're open.
--
-- A window is a flexible plan, not a contract. Unfinished projects can be added, moved
-- back to the backlog, swapped and reordered at any time. XP comes only from finishing:
--   * No edit to a window's project list ever writes to the XP ledger.
--   * Removing the last unfinished project used to complete the window (and pay its
--     bonus) as a side effect. Now the window stays open with everything done, until the
--     owner adds another project or wraps it up (finish_window).
--   * Finished projects keep their place and their XP; they can't be removed or swapped.
--
-- Backward compatible: one added column with a default, no rows removed, and the
-- existing functions keep their signatures.

alter table public.commitments add column position integer not null default 0;

update public.commitments c
set position = o.place
from (
  select id, row_number() over (partition by window_id order by added_at, id) as place
  from public.commitments
) o
where o.id = c.id;

-- Adds projects to a window. Already finished projects are accepted only while the
-- window is being started (it has no projects yet) and only when the owner asks, so
-- adding to a window in progress never awards XP.
create or replace function public.add_commitments(p_window uuid, p_items jsonb, p_include_finished boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  w public.commitment_windows;
  item jsonb;
  cid uuid;
  added uuid[] := '{}';
  p public.projects;
  starting boolean;
  place integer;
begin
  if me is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  select * into w from public.commitment_windows where id = p_window and owner_id = me for update;
  if not found then
    raise exception 'That window doesn''t exist.' using errcode = 'P0001';
  end if;
  if w.completed_at is not null then
    raise exception 'That window is finished. Start a new one to plan more projects.' using errcode = 'P0001';
  end if;
  select count(*) = 0, coalesce(max(position), 0) into starting, place
  from public.commitments where window_id = p_window;

  for item in select value from jsonb_array_elements(p_items) loop
    -- Locked, so the project can't be finished halfway through being added.
    select * into p from public.projects where id = (item ->> 'project_id')::uuid and owner_id = me for update;
    if not found then
      raise exception 'One of those projects doesn''t exist.' using errcode = 'P0001';
    end if;
    if p.status = 'completed' and not starting then
      raise exception '“%” is already finished, so it can''t join a window in progress.', p.name using errcode = 'P0001';
    end if;
    if p.status = 'completed' and not coalesce(p_include_finished, false) then
      raise exception '“%” is already finished. Choose to include finished projects to count it.', p.name using errcode = 'P0001';
    end if;
    cid := null;
    insert into public.commitments (owner_id, window_id, project_id, xp, position)
    values (me, p_window, p.id, (item ->> 'xp')::integer, place + 1)
    on conflict (project_id) do nothing
    returning id into cid;
    if cid is not null then
      place := place + 1;
      added := added || cid;
    end if;
  end loop;

  -- Awards settle after every project is in, so a finished project listed first can't
  -- make the window look complete before the rest arrive.
  if starting then
    foreach cid in array added loop
      perform public.sync_commitment(cid);
    end loop;
  end if;
end;
$$;

-- Moves an unfinished project back to the backlog. Only its place in the window goes;
-- the project, its pattern, notes, photo and status are untouched, and so is the ledger.
create or replace function public.remove_commitment(p_commitment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.commitments;
begin
  select * into c from public.commitments where id = p_commitment and owner_id = auth.uid() for update;
  if not found then
    raise exception 'That project isn''t in the window any more.' using errcode = 'P0001';
  end if;
  if c.award_id is not null then
    raise exception 'That project is finished and its XP is earned, so it stays in the window.' using errcode = 'P0001';
  end if;
  delete from public.commitments where id = c.id;
end;
$$;

-- Swaps an unfinished project for one from the backlog. The newcomer takes over the same
-- place and XP value. Repeating the same swap changes nothing.
create or replace function public.swap_commitment(p_commitment uuid, p_project uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  c public.commitments;
  p public.projects;
begin
  if me is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  select * into c from public.commitments where id = p_commitment and owner_id = me for update;
  if not found then
    raise exception 'That project isn''t in the window any more.' using errcode = 'P0001';
  end if;
  if c.project_id = p_project then
    return;
  end if;
  if c.award_id is not null then
    raise exception 'That project is finished and its XP is earned, so it stays in the window.' using errcode = 'P0001';
  end if;
  select * into p from public.projects where id = p_project and owner_id = me for update;
  if not found then
    raise exception 'That project doesn''t exist.' using errcode = 'P0001';
  end if;
  if p.status = 'completed' then
    raise exception '“%” is already finished, so it can''t join a window in progress.', p.name using errcode = 'P0001';
  end if;
  if p.archived_at is not null then
    raise exception '“%” is archived. Restore it first.', p.name using errcode = 'P0001';
  end if;
  if exists (select 1 from public.commitments where project_id = p.id) then
    raise exception '“%” is already in a window.', p.name using errcode = 'P0001';
  end if;
  update public.commitments set project_id = p.id, added_at = now() where id = c.id;
end;
$$;

-- Puts a window's projects in the given order. Any it doesn't name keep their order,
-- after the ones it does.
create or replace function public.reorder_commitments(p_window uuid, p_order uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.commitment_windows where id = p_window and owner_id = auth.uid() for update;
  if not found then
    raise exception 'That window doesn''t exist.' using errcode = 'P0001';
  end if;
  update public.commitments c
  set position = o.place
  from (
    select x.id,
      row_number() over (order by array_position(p_order, x.id) nulls last, x.position, x.added_at) as place
    from public.commitments x
    where x.window_id = p_window
  ) o
  where o.id = c.id and c.position is distinct from o.place;
end;
$$;

-- Wraps up an open window whose projects are all finished, paying its bonus once. Only
-- needed after the last unfinished project was moved out; finishing the last project
-- still completes the window by itself.
create or replace function public.finish_window(p_window uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
  fulfilled integer;
begin
  perform 1 from public.commitment_windows where id = p_window and owner_id = auth.uid() for update;
  if not found then
    raise exception 'That window doesn''t exist.' using errcode = 'P0001';
  end if;
  select count(*), count(award_id) into total, fulfilled from public.commitments where window_id = p_window;
  if total = 0 or fulfilled < total then
    raise exception 'There are still projects to finish in this window.' using errcode = 'P0001';
  end if;
  perform public.sync_window(p_window);
end;
$$;

revoke all on function public.swap_commitment(uuid, uuid) from public, anon;
revoke all on function public.reorder_commitments(uuid, uuid[]) from public, anon;
revoke all on function public.finish_window(uuid) from public, anon;
grant execute on function public.swap_commitment(uuid, uuid) to authenticated;
grant execute on function public.reorder_commitments(uuid, uuid[]) to authenticated;
grant execute on function public.finish_window(uuid) to authenticated;
