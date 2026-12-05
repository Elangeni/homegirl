-- Enrichment bookkeeping.
-- A field that enrichment looked for and didn't find has a field_values row with no
-- origin yet, so failed_attempts can count up (after 3, enrichment stops trying).
alter table public.field_values alter column origin drop not null;
