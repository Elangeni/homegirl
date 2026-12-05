-- Newer Supabase projects don't grant the Data API roles access to tables in public
-- automatically. Signed-in requests run as `authenticated`, so grant it table access
-- explicitly. Row-level security (forced, owner-only) still decides which rows it sees.
-- `anon` gets nothing: every page and API route requires a session.
grant usage on schema public to authenticated;

grant select, insert, update, delete on table
  public.sources,
  public.designers,
  public.patterns,
  public.pattern_aliases,
  public.acquisitions,
  public.copies,
  public.resources,
  public.assets,
  public.field_values,
  public.jobs,
  public.review_items
to authenticated;

grant execute on function public.normalize_key(text) to authenticated;
