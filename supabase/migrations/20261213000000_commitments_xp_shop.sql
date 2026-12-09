-- Project Studio: commitment windows, an XP ledger and the Whimsy Shop.
--
-- Replaces shopping goals as the way to work through the backlog. The shopping goal
-- tables and their rows stay (history and export); the app no longer shows them.
--
-- A window is a set of existing projects the owner commits to finishing. Windows are
-- completion-based: no dates, deadlines or speed. Each commitment is worth some XP,
-- awarded when its project is completed; when every commitment is fulfilled the window
-- completes on its own and its bonus is awarded. Reopening a project reverses its XP
-- (and the window's bonus, reopening the window).
--
-- XP lives in an append-only ledger. The balance is the sum of the ledger, never stored.
-- Awards are idempotent: a commitment holds at most one live award (award_id), a window
-- at most one live bonus (bonus_id), and each entry can be reversed at most once. The
-- balance can never go below zero.
--
-- Rewards are a personal wishlist priced in XP. Redeeming one spends XP; it moves to the
-- purchased history and can be undone, which refunds the XP. No real money moves.

create table public.commitment_windows (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text check (name is null or char_length(btrim(name)) between 1 and 200),
  bonus_xp integer not null default 50 check (bonus_xp between 0 and 100000),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  -- The live bonus entry while the window is complete; set by sync_window only.
  bonus_id uuid
);

create index commitment_windows_open on public.commitment_windows (owner_id) where completed_at is null;

create table public.commitments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  window_id uuid not null references public.commitment_windows (id) on delete cascade,
  -- Restrict: a committed project can be archived, not deleted.
  project_id uuid not null references public.projects (id) on delete restrict,
  xp integer not null check (xp between 1 and 100000),
  added_at timestamptz not null default now(),
  -- The live award entry while the project is completed; set by sync_commitment only.
  award_id uuid,
  -- A project is committed in one window, ever, so it can't earn XP twice.
  constraint commitments_project unique (project_id)
);

create index commitments_window on public.commitments (window_id);

create type public.xp_kind as enum ('project', 'window', 'redemption', 'refund', 'correction');

create table public.rewards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  xp_cost integer not null check (xp_cost between 1 and 1000000),
  link_url text check (link_url is null or link_url ~ '^https?://'),
  image_url text check (image_url is null or image_url ~ '^https://'),
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger rewards_touch before update on public.rewards
  for each row execute function public.touch_updated_at();

create table public.reward_redemptions (
  -- Made by the browser for each press of Redeem, so a repeated request redeems once.
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Restrict: a reward with history can't be deleted out from under its ledger.
  reward_id uuid not null references public.rewards (id) on delete restrict,
  xp_cost integer not null check (xp_cost > 0),
  redeemed_at timestamptz not null default now(),
  reversed_at timestamptz
);

-- A reward is redeemed at most once at a time; undoing it puts it back in the shop.
create unique index reward_redemptions_live on public.reward_redemptions (reward_id) where reversed_at is null;

create table public.xp_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.xp_kind not null,
  amount integer not null check (amount <> 0),
  -- What the entry is about. Names are copied so the ledger reads on its own.
  label text not null,
  project_id uuid references public.projects (id) on delete set null,
  -- Restrict: a window with XP history can't be deleted.
  window_id uuid references public.commitment_windows (id) on delete restrict,
  commitment_id uuid references public.commitments (id) on delete set null,
  redemption_id uuid references public.reward_redemptions (id) on delete restrict,
  -- A correction or refund points at the entry it undoes; each entry is undone once.
  reverses_id uuid references public.xp_entries (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  constraint xp_entries_reverses_once unique (reverses_id),
  -- One spend per redemption.
  constraint xp_entries_sign check (
    (kind in ('project', 'window') and amount > 0)
    or (kind = 'redemption' and amount < 0 and redemption_id is not null)
    or (kind = 'refund' and amount > 0 and reverses_id is not null)
    or kind = 'correction'
  )
);

create unique index xp_entries_one_spend on public.xp_entries (redemption_id) where kind = 'redemption';
create index xp_entries_owner on public.xp_entries (owner_id, created_at);

alter table public.commitments
  add constraint commitments_award foreign key (award_id) references public.xp_entries (id) on delete restrict;
alter table public.commitment_windows
  add constraint commitment_windows_bonus foreign key (bonus_id) references public.xp_entries (id) on delete restrict;

do $$
declare
  t text;
begin
  foreach t in array array['commitment_windows', 'commitments', 'rewards', 'reward_redemptions', 'xp_entries']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (owner_id = (select auth.uid()))
         with check (owner_id = (select auth.uid()))',
      t || '_owner_only', t
    );
    -- Supabase grants new tables to API roles by default; start from nothing.
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- The owner edits windows and rewards directly. Award and bonus pointers, redemptions
-- and the ledger change only through the functions below, so the books always balance.
grant select, delete on table public.commitment_windows to authenticated;
grant insert (id, name, bonus_xp), update (name, bonus_xp) on table public.commitment_windows to authenticated;
grant select on table public.commitments to authenticated;
grant update (xp) on table public.commitments to authenticated;
grant select, insert, update, delete on table public.rewards to authenticated;
grant select on table public.reward_redemptions to authenticated;
grant select on table public.xp_entries to authenticated;

-- Serializes every XP write for one owner, so the balance check can't race.
create or replace function public.xp_lock(p_owner uuid)
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('homegirl-xp:' || p_owner::text, 0));
$$;

create or replace function public.xp_balance(p_owner uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(amount), 0)::integer from public.xp_entries where owner_id = p_owner;
$$;

-- The balance never goes below zero, whatever wrote the entry.
create or replace function public.xp_entries_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.amount < 0 then
    perform public.xp_lock(new.owner_id);
    if public.xp_balance(new.owner_id) < 0 then
      raise exception 'That would take your XP below zero. Undo a redeemed reward first.' using errcode = 'P0001';
    end if;
  end if;
  return null;
end;
$$;

create trigger xp_entries_no_debt after insert on public.xp_entries
  for each row execute function public.xp_entries_guard();

-- Window state follows its commitments: complete (with a live bonus) exactly when it
-- has at least one commitment and every one holds a live award. Safe to call any
-- number of times; it only writes when the state is out of step.
create or replace function public.sync_window(p_window uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.commitment_windows;
  total integer;
  fulfilled integer;
  entry uuid;
begin
  select * into w from public.commitment_windows where id = p_window for update;
  if not found then return; end if;
  perform public.xp_lock(w.owner_id);
  select count(*), count(award_id) into total, fulfilled from public.commitments where window_id = p_window;

  if total > 0 and fulfilled = total then
    if w.completed_at is null then
      if w.bonus_xp > 0 then
        insert into public.xp_entries (owner_id, kind, amount, label, window_id)
        values (w.owner_id, 'window', w.bonus_xp, coalesce(w.name, 'Commitment window') || ' complete', w.id)
        returning id into entry;
      end if;
      update public.commitment_windows set completed_at = now(), bonus_id = entry where id = w.id;
    end if;
  elsif w.completed_at is not null then
    if w.bonus_id is not null then
      insert into public.xp_entries (owner_id, kind, amount, label, window_id, reverses_id)
      select w.owner_id, 'correction', -e.amount, 'Reopened: ' || e.label, w.id, e.id
      from public.xp_entries e where e.id = w.bonus_id;
    end if;
    update public.commitment_windows set completed_at = null, bonus_id = null where id = w.id;
  end if;
end;
$$;

-- A commitment holds a live award exactly while its project is completed.
create or replace function public.sync_commitment(p_commitment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.commitments;
  p public.projects;
  entry uuid;
begin
  select * into c from public.commitments where id = p_commitment for update;
  if not found then return; end if;
  perform public.xp_lock(c.owner_id);
  select * into p from public.projects where id = c.project_id;

  if p.status = 'completed' and c.award_id is null then
    insert into public.xp_entries (owner_id, kind, amount, label, project_id, window_id, commitment_id)
    values (c.owner_id, 'project', c.xp, p.name, p.id, c.window_id, c.id)
    returning id into entry;
    update public.commitments set award_id = entry where id = c.id;
  elsif p.status <> 'completed' and c.award_id is not null then
    insert into public.xp_entries (owner_id, kind, amount, label, project_id, window_id, commitment_id, reverses_id)
    select c.owner_id, 'correction', -e.amount, 'Reopened: ' || e.label, p.id, c.window_id, c.id, e.id
    from public.xp_entries e where e.id = c.award_id;
    update public.commitments set award_id = null where id = c.id;
  end if;
  perform public.sync_window(c.window_id);
end;
$$;

-- Completing or reopening a project settles its commitment, whichever page changed it.
create or replace function public.projects_sync_commitment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c uuid;
begin
  if new.status is distinct from old.status then
    for c in select id from public.commitments where project_id = new.id loop
      perform public.sync_commitment(c);
    end loop;
  end if;
  return null;
end;
$$;

create trigger projects_commitment after update of status on public.projects
  for each row execute function public.projects_sync_commitment();

-- Adds projects to a window. p_items is [{project_id, xp}, ...]. A project that is
-- already completed is only accepted when p_include_finished is true, so XP is never
-- awarded for past work unless the owner chooses it.
create or replace function public.add_commitments(p_window uuid, p_items jsonb, p_include_finished boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  item jsonb;
  cid uuid;
  p public.projects;
begin
  if me is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.commitment_windows where id = p_window and owner_id = me) then
    raise exception 'That window doesn''t exist.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.commitment_windows where id = p_window and completed_at is not null) then
    raise exception 'That window is complete. Start a new one to make more commitments.' using errcode = 'P0001';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    select * into p from public.projects where id = (item ->> 'project_id')::uuid and owner_id = me;
    if not found then
      raise exception 'One of those projects doesn''t exist.' using errcode = 'P0001';
    end if;
    if p.status = 'completed' and not p_include_finished then
      raise exception '“%” is already finished. Choose to include finished projects to count it.', p.name using errcode = 'P0001';
    end if;
    cid := null;
    insert into public.commitments (owner_id, window_id, project_id, xp)
    values (me, p_window, p.id, (item ->> 'xp')::integer)
    on conflict (project_id) do nothing
    returning id into cid;
    if cid is not null then
      perform public.sync_commitment(cid);
    end if;
  end loop;
  perform public.sync_window(p_window);
end;
$$;

-- Removes an unfulfilled commitment. A fulfilled one holds XP: reopen the project first.
create or replace function public.remove_commitment(p_commitment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.commitments;
begin
  select * into c from public.commitments where id = p_commitment and owner_id = auth.uid();
  if not found then
    raise exception 'That commitment doesn''t exist.' using errcode = 'P0001';
  end if;
  if c.award_id is not null then
    raise exception 'That project is finished and its XP is earned. Reopen it first to remove it.' using errcode = 'P0001';
  end if;
  delete from public.commitments where id = c.id;
  perform public.sync_window(c.window_id);
end;
$$;

-- Changing a commitment's XP while it holds an award would unbalance the books.
create or replace function public.commitments_xp_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.xp is distinct from old.xp and old.award_id is not null then
    raise exception 'That project''s XP is already earned. Reopen it to change its value.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger commitments_xp before update of xp on public.commitments
  for each row execute function public.commitments_xp_guard();

create or replace function public.windows_bonus_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.bonus_xp is distinct from old.bonus_xp and old.completed_at is not null then
    raise exception 'That window is complete and its bonus is earned.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger windows_bonus before update of bonus_xp on public.commitment_windows
  for each row execute function public.windows_bonus_guard();

-- Redeems a reward: checks the balance, spends the XP and records the redemption in one
-- transaction. p_id comes from the browser; repeating the same call changes nothing.
create or replace function public.redeem_reward(p_id uuid, p_reward uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r public.rewards;
begin
  if me is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  perform public.xp_lock(me);
  if exists (select 1 from public.reward_redemptions where id = p_id and owner_id = me) then
    return;
  end if;
  select * into r from public.rewards where id = p_reward and owner_id = me for update;
  if not found then
    raise exception 'That reward doesn''t exist.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.reward_redemptions where reward_id = r.id and reversed_at is null) then
    raise exception 'You’ve already redeemed that one.' using errcode = 'P0001';
  end if;
  if public.xp_balance(me) < r.xp_cost then
    raise exception 'Not enough XP for that yet.' using errcode = 'P0001';
  end if;
  insert into public.reward_redemptions (id, owner_id, reward_id, xp_cost) values (p_id, me, r.id, r.xp_cost);
  insert into public.xp_entries (owner_id, kind, amount, label, redemption_id)
  values (me, 'redemption', -r.xp_cost, r.title, p_id);
end;
$$;

-- Undoes a redemption: refunds its XP and puts the reward back in the shop.
create or replace function public.undo_redemption(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  red public.reward_redemptions;
begin
  if me is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  perform public.xp_lock(me);
  select * into red from public.reward_redemptions where id = p_id and owner_id = me for update;
  if not found then
    raise exception 'That redemption doesn''t exist.' using errcode = 'P0001';
  end if;
  if red.reversed_at is not null then
    return;
  end if;
  update public.reward_redemptions set reversed_at = now() where id = red.id;
  insert into public.xp_entries (owner_id, kind, amount, label, redemption_id, reverses_id)
  select me, 'refund', -e.amount, 'Undone: ' || e.label, red.id, e.id
  from public.xp_entries e where e.redemption_id = red.id and e.kind = 'redemption';
end;
$$;

-- The functions that write XP run as definer, because the owner can't write the ledger
-- or the award pointers directly. Each acts only on the caller's own rows: the entry
-- points check auth.uid(), and the project trigger fires only for rows row-level
-- security let the caller update. sync_* are internal and can't be called over the API.
revoke all on function public.xp_lock(uuid) from public, anon, authenticated;
revoke all on function public.xp_entries_guard() from public, anon, authenticated;
revoke all on function public.projects_sync_commitment() from public, anon, authenticated;
revoke all on function public.commitments_xp_guard() from public, anon, authenticated;
revoke all on function public.windows_bonus_guard() from public, anon, authenticated;
revoke all on function public.sync_window(uuid) from public, anon, authenticated;
revoke all on function public.sync_commitment(uuid) from public, anon, authenticated;
revoke all on function public.xp_balance(uuid) from public, anon, authenticated;
grant execute on function public.xp_balance(uuid) to authenticated;
revoke all on function public.add_commitments(uuid, jsonb, boolean) from public, anon;
revoke all on function public.remove_commitment(uuid) from public, anon;
revoke all on function public.redeem_reward(uuid, uuid) from public, anon;
revoke all on function public.undo_redemption(uuid) from public, anon;
grant execute on function public.add_commitments(uuid, jsonb, boolean) to authenticated;
grant execute on function public.remove_commitment(uuid) to authenticated;
grant execute on function public.redeem_reward(uuid, uuid) to authenticated;
grant execute on function public.undo_redemption(uuid) to authenticated;
