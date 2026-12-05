-- Keep each original seed row (and later, parsed receipt fields) exactly as it arrived,
-- so the import can be re-checked against its input without the file.
alter table public.sources add column raw jsonb;
