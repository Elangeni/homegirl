-- Purchases & Deliveries, milestone 1: orders from email.
--
-- Every order or receipt email that reaches intake becomes an order, whether or not
-- it holds a pattern. A pattern purchase is also filed in Pattern Library from the
-- same source; an order line links to that acquisition. No universal record: these
-- tables belong to purchases only. Shipments and tracking arrive in milestone 2.
--
-- Every write is keyed: merchants by normalized name, orders by merchant + order
-- number (or the email that brought an order with no number), lines by a key made
-- from the line itself. Reprocessing an email changes nothing.
--
-- No addresses, recipient names, phone numbers or card digits are stored.

create type public.order_status as enum ('open', 'cancelled', 'closed');
create type public.purchase_email_role as enum ('order_confirmation', 'shipping_notice', 'delivery_notice', 'cancellation');

create table public.merchants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  normalized_name text generated always as (public.normalize_key(name)) stored not null,
  -- Sender domains seen on this merchant's emails, for matching later mail.
  sender_domains text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint merchants_key unique (owner_id, normalized_name)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  merchant_id uuid not null references public.merchants (id) on delete restrict,
  -- normalize_key(order number), or 'src:' + the source id when the email gives none.
  order_key text not null,
  -- As printed, without a leading '#'.
  order_number text,
  ordered_on date not null,
  status public.order_status not null default 'open',
  -- true: the email shows shipping; false: digital only; null: the email doesn't say.
  expects_shipment boolean,
  -- Hidden by the owner (a mistaken or someone else's order); reversible.
  hidden_at timestamptz,
  -- Fields the owner set by hand; automated runs never overwrite them.
  manual_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_key unique (owner_id, merchant_id, order_key)
);

create index orders_owner_date on public.orders (owner_id, ordered_on desc);

create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  -- normalize_key(title + variant), with '#2', '#3' for repeats on the same receipt.
  line_key text not null,
  position smallint not null check (position > 0),
  title text not null,
  variant text,
  quantity integer not null default 1 check (quantity > 0),
  -- The line price as printed on the receipt; null when it shows none.
  price numeric(12, 2),
  is_pattern boolean,
  -- The Pattern Library acquisition filed from the same line, when it is a pattern.
  acquisition_id uuid references public.acquisitions (id) on delete set null,
  manual_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_lines_key unique (order_id, line_key)
);

create index order_lines_acquisition on public.order_lines (acquisition_id);

-- Provenance: every email that told us something about an order.
create table public.order_sources (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  source_id uuid not null references public.sources (id) on delete cascade,
  role public.purchase_email_role not null,
  created_at timestamptz not null default now(),
  primary key (order_id, source_id)
);

create index order_sources_source on public.order_sources (source_id);

create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();
create trigger order_lines_touch before update on public.order_lines
  for each row execute function public.touch_updated_at();

alter table public.merchants enable row level security;
alter table public.merchants force row level security;
alter table public.orders enable row level security;
alter table public.orders force row level security;
alter table public.order_lines enable row level security;
alter table public.order_lines force row level security;
alter table public.order_sources enable row level security;
alter table public.order_sources force row level security;

create policy merchants_owner_only on public.merchants for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy orders_owner_only on public.orders for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy order_lines_owner_only on public.order_lines for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy order_sources_owner_only on public.order_sources for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

grant select, insert, update, delete on table
  public.merchants,
  public.orders,
  public.order_lines,
  public.order_sources
to authenticated;
revoke all on table public.merchants, public.orders, public.order_lines, public.order_sources from anon;
