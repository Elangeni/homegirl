-- Google Takeout history is uploaded from the Sources page by the signed-in owner,
-- so the owner may add emails to their own folder of the private inbound-email bucket.
-- Additive: no existing rows or policies change. Reading stays owner-only (see
-- 20261208000000_live_intake.sql); deleting stays with the job client.
create policy inbound_email_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'inbound-email' and (storage.foldername(name))[1] = (select auth.uid())::text);
