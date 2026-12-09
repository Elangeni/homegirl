-- Whimsy Shop reward tiers. A reward's price comes from its tier, not from the owner
-- typing a number. Five tiers, each with a fixed key (which also sets its look) and an
-- owner-editable name and default cost.
--
-- Changing a tier's cost reprices the rewards in that tier that are on the shelf.
-- Redeemed rewards keep the price they were redeemed at, and the ledger and
-- reward_redemptions are never touched, so history stays as it happened. A redemption
-- that's undone goes back on the shelf at its tier's current price.

create table public.reward_tiers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null check (key in ('little', 'lovely', 'special', 'luxury', 'grand')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  xp_cost integer not null check (xp_cost between 1 and 1000000),
  position smallint not null check (position between 1 and 5),
  updated_at timestamptz not null default now(),
  constraint reward_tiers_key unique (owner_id, key)
);

create trigger reward_tiers_touch before update on public.reward_tiers
  for each row execute function public.touch_updated_at();

alter table public.reward_tiers enable row level security;
alter table public.reward_tiers force row level security;
create policy reward_tiers_owner_only on public.reward_tiers for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on table public.reward_tiers from anon, authenticated;
-- The set of tiers is fixed; the owner renames and reprices them.
grant select on table public.reward_tiers to authenticated;
grant update (name, xp_cost) on table public.reward_tiers to authenticated;

-- The five tiers with their starting names and costs, for one owner. Keyed, so running
-- it again changes nothing (and never undoes the owner's edits).
create or replace function public.seed_reward_tiers(p_owner uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.reward_tiers (owner_id, key, name, xp_cost, position)
  values
    (p_owner, 'little', 'Little Indulgence', 30, 1),
    (p_owner, 'lovely', 'Lovely Treat', 60, 2),
    (p_owner, 'special', 'Special Treasure', 100, 3),
    (p_owner, 'luxury', 'Luxury Reward', 200, 4),
    (p_owner, 'grand', 'Grand Reward', 400, 5)
  on conflict (owner_id, key) do nothing;
$$;

-- For the signed-in owner, so the app can make sure the tiers exist before showing them.
create or replace function public.ensure_reward_tiers()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  perform public.seed_reward_tiers(auth.uid());
end;
$$;

revoke all on function public.seed_reward_tiers(uuid) from public, anon, authenticated;
revoke all on function public.ensure_reward_tiers() from public, anon;
grant execute on function public.ensure_reward_tiers() to authenticated;

alter table public.rewards add column tier_id uuid references public.reward_tiers (id) on delete restrict;
create index rewards_tier on public.rewards (tier_id);

-- Rewards from before tiers: each goes to the cheapest tier that covers its old price
-- (or the top tier), and takes that tier's price if it's still on the shelf.
do $$
declare
  o uuid;
begin
  for o in select distinct owner_id from public.rewards loop
    perform public.seed_reward_tiers(o);
  end loop;
end;
$$;

update public.rewards r
set tier_id = coalesce(
  (select t.id from public.reward_tiers t where t.owner_id = r.owner_id and t.xp_cost >= r.xp_cost order by t.xp_cost limit 1),
  (select t.id from public.reward_tiers t where t.owner_id = r.owner_id and t.key = 'grand')
)
where r.tier_id is null;

update public.rewards r
set xp_cost = t.xp_cost
from public.reward_tiers t
where t.id = r.tier_id
  and not exists (select 1 from public.reward_redemptions x where x.reward_id = r.id and x.reversed_at is null);

alter table public.rewards alter column tier_id set not null;

-- A reward's price is its tier's: set on insert and whenever its tier changes, while it's
-- on the shelf. A redeemed reward's price is history and doesn't move.
create or replace function public.rewards_price_from_tier()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cost integer;
begin
  select xp_cost into cost from public.reward_tiers where id = new.tier_id and owner_id = new.owner_id;
  if cost is null then
    raise exception 'Choose a reward tier.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT'
     or not exists (select 1 from public.reward_redemptions x where x.reward_id = new.id and x.reversed_at is null) then
    new.xp_cost := cost;
  end if;
  return new;
end;
$$;

create trigger rewards_price before insert or update of tier_id on public.rewards
  for each row execute function public.rewards_price_from_tier();

-- Repricing a tier reprices the rewards on its shelf, and nothing else.
create or replace function public.reward_tiers_reprice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.xp_cost is distinct from old.xp_cost then
    update public.rewards r
    set xp_cost = new.xp_cost
    where r.tier_id = new.id
      and not exists (select 1 from public.reward_redemptions x where x.reward_id = r.id and x.reversed_at is null);
  end if;
  return null;
end;
$$;

create trigger reward_tiers_reprice after update of xp_cost on public.reward_tiers
  for each row execute function public.reward_tiers_reprice();

revoke all on function public.rewards_price_from_tier() from public, anon, authenticated;
revoke all on function public.reward_tiers_reprice() from public, anon, authenticated;

-- The owner no longer sets a price; the tier does.
revoke insert, update on table public.rewards from authenticated;
grant insert (id, owner_id, title, tier_id, link_url, image_url, image_path) on table public.rewards to authenticated;
grant update (title, tier_id, link_url, image_url, image_path) on table public.rewards to authenticated;

-- Undoing a redemption puts the reward back on the shelf at its tier's current price.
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
  update public.rewards r set xp_cost = t.xp_cost
  from public.reward_tiers t
  where r.id = red.reward_id and t.id = r.tier_id;
end;
$$;

-- The inaugural shelf, for the owner (every account in this single-owner app). Keyed on
-- title, so it's added once and never duplicated or restored after it's removed by hand.
do $$
declare
  o uuid;
  item record;
begin
  for o in select id from auth.users loop
    perform public.seed_reward_tiers(o);
    if exists (select 1 from public.preferences where owner_id = o and key = 'whimsy_shop_starter_set') then
      continue;
    end if;
    for item in
      select * from (values ('Stationery set', 'lovely'), ('Wax seal kit', 'lovely'), ('Personalized library embosser', 'special')) as v(title, tier)
    loop
      insert into public.rewards (owner_id, title, tier_id, xp_cost)
      select o, item.title, t.id, t.xp_cost
      from public.reward_tiers t
      where t.owner_id = o and t.key = item.tier
        and not exists (select 1 from public.rewards r where r.owner_id = o and r.title = item.title);
    end loop;
    insert into public.preferences (owner_id, key, value) values (o, 'whimsy_shop_starter_set', 'true'::jsonb)
    on conflict do nothing;
  end loop;
end;
$$;
