-- PS Drishti · 0600 · Storage buckets. Both private: files are served through short-lived
-- signed URLs created for a signed-in user, never public links.
--   property-photos/<property_id>/<file>
--   purchase-orders/<booking_id>/<file>

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('property-photos', 'property-photos', false, 10485760, array['image/jpeg','image/png','image/webp']),
  ('purchase-orders', 'purchase-orders', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'property-photos' and app.has_perm('property.view'));
create policy "photos: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'property-photos' and app.has_perm('property.routine_edit')
              and exists (select 1 from public.properties p where p.id::text = (storage.foldername(name))[1]));

create policy "po: read" on storage.objects for select to authenticated
  using (bucket_id = 'purchase-orders' and app.has_perm('po.view'));
create policy "po: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'purchase-orders' and app.has_perm('booking.create')
              and exists (select 1 from public.bookings b where b.id::text = (storage.foldername(name))[1]));
-- No update or delete policies: uploaded evidence is never overwritten from the app.
