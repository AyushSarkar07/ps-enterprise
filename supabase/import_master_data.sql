-- Data-only importer used by scripts/import/send-via-gate.ts. Not a migration: it is created for
-- the initial load behind a one-time token and dropped straight after. It writes fixed columns
-- from a JSON payload; it never executes text it receives.
create or replace function app.import_master_data(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job uuid := (p->'job'->>'id')::uuid;
  r record;
begin
  if exists (select 1 from public.import_jobs where file_sha256 = p->'job'->>'file_sha256' and status = 'committed') then
    raise exception 'This exact file was already imported';
  end if;
  if exists (select 1 from public.properties) then
    raise exception 'The property master is not empty; the initial import only runs into an empty master';
  end if;

  insert into public.import_jobs (id, source_file, file_sha256, kind, status, stats, committed_at)
  values (v_job, p->'job'->>'source_file', p->'job'->>'file_sha256', 'master_template', 'committed', p->'job'->'stats', now());

  insert into public.landlords (id, code, name, phone, landlord_type, tax_name, tax_rate, notes, source)
  select x.id, 'LL-' || lpad(nextval('public.landlord_code_seq')::text, 4, '0'), x.name, x.phone, x.landlord_type, x.tax_name, x.tax_rate, x.notes, x.source
  from jsonb_to_recordset(p->'landlords') as x(id uuid, name text, phone text, landlord_type text, tax_name text, tax_rate numeric, notes text, source jsonb);

  insert into public.clients (id, code, name, contact_person, phone, email, billing_address, gstin, pan, remarks, source)
  select x.id, 'CL-' || lpad(nextval('public.client_code_seq')::text, 4, '0'), x.name, x.contact_person, x.phone, x.email, x.billing_address, x.gstin, x.pan, x.remarks, x.source
  from jsonb_to_recordset(p->'clients') as x(id uuid, name text, contact_person text, phone text, email text, billing_address text, gstin text, pan text, remarks text, source jsonb);

  for r in select * from jsonb_to_recordset(p->'properties') as x(
      id uuid, code text, district text, place text, location_desc text, landmark text, latitude numeric, longitude numeric,
      holding_type text, width_ft numeric, height_ft numeric, side_type text, faces_count smallint, quantity int, lighting text,
      landlord_id uuid, lease_start date, lease_end date, needs_reconciliation boolean, base_rate numeric, disputed boolean, source jsonb)
  loop
    insert into public.properties (id, code, district_id, place, location_desc, landmark, latitude, longitude, holding_type, width_ft, height_ft,
        side_type, faces_count, quantity, lighting, landlord_id, lease_start, lease_end, needs_reconciliation, source, approved_at)
    values (r.id, r.code, (select id from public.districts where name = r.district), r.place, r.location_desc, r.landmark, r.latitude, r.longitude,
        r.holding_type, r.width_ft, r.height_ft, r.side_type, r.faces_count, r.quantity, r.lighting, r.landlord_id, r.lease_start, r.lease_end,
        r.needs_reconciliation, r.source, now());
    perform app.sync_faces(r.id);
    if r.base_rate is not null then
      insert into public.property_rates (property_id, base_rate) values (r.id, r.base_rate);
    end if;
    if r.disputed then
      insert into public.disputes (code, property_id, reason_code, reason_text, reported_on, remarks, source)
      values ('DSP-' || lpad(nextval('public.dispute_code_seq')::text, 4, '0'), r.id, 'other', 'Marked "Dispute" in the site list',
              (p->'job'->>'import_date')::date,
              'Imported. The original date and reason were not recorded in the source; reported date is the import date.',
              jsonb_build_object('import_job', v_job, 'reported_on_is_import_date', true));
    end if;
    insert into public.activity_log (actor_name, action, entity_type, entity_id, entity_label, property_id, summary, after)
    values ('Import', 'property.imported', 'property', r.id, r.code, r.id, 'Imported from the Excel master',
            jsonb_build_object('import_job', v_job, 'source_file', p->'job'->>'source_file'));
  end loop;
  perform setval('public.property_code_seq', (select coalesce(max(split_part(code, '-', 2)::int), 0) from public.properties));

  for r in select * from jsonb_to_recordset(p->'bookings') as x(
      id uuid, property_id uuid, face_label text, client_id uuid, client_name text, units int, start_date date, end_date date,
      po_number text, agency_name text, notes text, monthly_rate numeric, total_amount numeric, source jsonb)
  loop
    insert into public.bookings (id, property_id, face_id, client_id, client_name_snapshot, units, start_date, end_date,
        status, po_number, agency_name, notes, origin, source)
    values (r.id, r.property_id, (select id from public.property_faces where property_id = r.property_id and label = r.face_label),
        r.client_id, r.client_name, r.units, r.start_date, r.end_date, 'confirmed', r.po_number, r.agency_name, r.notes, 'import', r.source);
    if r.monthly_rate is not null or r.total_amount is not null then
      insert into public.booking_financials (booking_id, monthly_rate, total_amount) values (r.id, r.monthly_rate, r.total_amount);
    end if;
  end loop;

  insert into public.import_issues (job_id, severity, entity, source_ref, issue_code, message, raw)
  select v_job, x.severity, x.entity, x.source_ref, x.issue_code, x.message, x.raw
  from jsonb_to_recordset(p->'issues') as x(severity text, entity text, source_ref text, issue_code text, message text, raw jsonb);

  insert into public.activity_log (actor_name, action, entity_type, entity_id, entity_label, summary, after)
  values ('Import', 'import.committed', 'import', v_job, p->'job'->>'source_file',
          format('%s properties, %s bookings imported', jsonb_array_length(p->'properties'), jsonb_array_length(p->'bookings')),
          p->'job'->'stats');

  return jsonb_build_object('job_id', v_job, 'properties', jsonb_array_length(p->'properties'), 'bookings', jsonb_array_length(p->'bookings'));
end $$;
