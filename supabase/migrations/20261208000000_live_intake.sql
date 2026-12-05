-- Live intake: inbound receipt emails and the nightly run that processes them.
--
-- An email is a source (kind 'email', keyed by its Message-ID, so the same email
-- arriving by forwarding and later through Takeout is one source). Its pipeline steps
-- are jobs keyed by source + step, so a retried or duplicated delivery lands on the
-- same rows. The raw message is kept privately in the inbound-email bucket.

create table public.nightly_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  -- Counts only (emails read, unreadable, patterns added, enrichment), never content.
  summary jsonb not null default '{}'::jsonb,
  error text,
  -- Set when this run's failure triggered the two-nights-in-a-row alert email.
  alerted_at timestamptz
);

create index nightly_runs_recent on public.nightly_runs (owner_id, started_at desc);

alter table public.nightly_runs enable row level security;
alter table public.nightly_runs force row level security;
create policy nightly_runs_owner_only on public.nightly_runs for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on table public.nightly_runs to authenticated;
revoke all on table public.nightly_runs from anon;

-- The queue sweep: due jobs, oldest first.
create index jobs_due on public.jobs (status, run_after) where status in ('pending', 'failed');

-- Raw inbound emails (JSON: sender, subject, text, HTML). Private; owner-readable only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inbound-email', 'inbound-email', false, 26214400, array['application/json'])
on conflict (id) do nothing;

create policy inbound_email_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'inbound-email' and (storage.foldername(name))[1] = (select auth.uid())::text);
