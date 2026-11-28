-- PS Drishti · 0400 · Write API.
-- Every mutation the app performs is one of these SECURITY DEFINER functions. Each one:
--   checks a permission, validates, writes, and records an activity-log entry in the same
--   transaction. Tables grant no INSERT/UPDATE/DELETE to `authenticated` (see 0500), so these
--   functions are the only way in for a signed-in user, whether through the UI or the raw API.

-- ---------------------------------------------------------------------------------------------
-- Properties: faces, approval workflow, routine edits
-- ---------------------------------------------------------------------------------------------
-- Fields that require owner approval when added or changed.
create function app.core_property_fields() returns text[]
language sql immutable as $$
  select array['district_id','city','place','latitude','longitude','holding_type','width_ft','height_ft',
               'size_note','side_type','faces_count','quantity','lighting','landlord_id',
               'lease_start','lease_end','base_rate']
$$;

-- Bring property_faces in line with the property's side type, faces and quantity.
-- Pooled types with quantity > 1 get one POOL face whose capacity is the unit count.
create function app.sync_faces(p_property uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.properties%rowtype;
  v_pooled boolean;
  v_labels text[];
  v_cap int;
  f record;
begin
  select * into p from public.properties where id = p_property;
  select is_pooled into v_pooled from public.holding_types where key = p.holding_type;
  if v_pooled and p.quantity > 1 then
    v_labels := array['POOL'];
    v_cap := p.quantity;
  else
    v_cap := 1;
    select array_agg(chr(64 + g)) into v_labels
      from generate_series(1, case when p.side_type = 'one' then 1 else greatest(p.faces_count, 2) end) g;
  end if;

  for f in select * from public.property_faces where property_id = p_property and active and not (label = any(v_labels)) loop
    if exists (select 1 from public.bookings b where b.face_id = f.id and b.status = 'confirmed'
               and (b.end_date is null or b.end_date >= current_date)) then
      raise exception 'Face % of % still has current or future bookings; end or move them first', f.label, p.code
        using errcode = '23514';
    end if;
    update public.property_faces set active = false where id = f.id;
  end loop;

  insert into public.property_faces (property_id, label, capacity_units)
    select p_property, l, v_cap from unnest(v_labels) l
  on conflict (property_id, label) do update set active = true, capacity_units = excluded.capacity_units;

  if v_cap > 1 then
    if app.face_peak_units((select id from public.property_faces where property_id = p_property and label = 'POOL'),
                           daterange(current_date, null, '[]')) > v_cap then
      raise exception 'Quantity % is below units already booked on %', v_cap, p.code using errcode = '23514';
    end if;
  end if;
end $$;

-- Live values of the given keys, for before/after display and staleness checks.
create function app.property_snapshot(p_property uuid, p_keys text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
  from (
    select e.key as k, e.value as v
    from public.properties p, jsonb_each(to_jsonb(p)) e
    where p.id = p_property and e.key = any(p_keys)
    union all
    select 'base_rate', to_jsonb(r.base_rate)
    from public.property_rates r
    where r.property_id = p_property and 'base_rate' = any(p_keys)
  ) s
$$;

create function app.apply_property_change(p_req public.property_change_requests) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.properties%rowtype;
  v_id uuid;
  v_prefix text;
  v_props jsonb := p_req.proposed - 'base_rate';
begin
  if p_req.kind = 'create' then
    select code_prefix into v_prefix from public.districts where id = (p_req.proposed->>'district_id')::smallint;
    if v_prefix is null then
      raise exception 'Unknown district' using errcode = '23503';
    end if;
    r := jsonb_populate_record(null::public.properties, v_props);
    insert into public.properties (code, district_id, city, place, location_desc, landmark, latitude, longitude,
        holding_type, width_ft, height_ft, size_note, side_type, faces_count, quantity, lighting,
        landlord_id, lease_start, lease_end, remarks, created_by, approved_at, approved_by)
    values (v_prefix || '-' || lpad(nextval('public.property_code_seq')::text, 4, '0'),
        r.district_id, r.city, r.place, r.location_desc, r.landmark, r.latitude, r.longitude,
        r.holding_type, r.width_ft, r.height_ft, r.size_note, r.side_type, coalesce(r.faces_count, 1),
        coalesce(r.quantity, 1), coalesce(r.lighting, 'nonlit'),
        r.landlord_id, r.lease_start, r.lease_end, r.remarks, p_req.submitted_by, now(), auth.uid())
    returning id into v_id;
  else
    v_id := p_req.property_id;
    select * into r from public.properties where id = v_id for update;
    r := jsonb_populate_record(r, v_props);
    update public.properties set
      district_id = r.district_id, city = r.city, place = r.place, latitude = r.latitude, longitude = r.longitude,
      holding_type = r.holding_type, width_ft = r.width_ft, height_ft = r.height_ft, size_note = r.size_note,
      side_type = r.side_type, faces_count = r.faces_count, quantity = r.quantity, lighting = r.lighting,
      landlord_id = r.landlord_id, lease_start = r.lease_start, lease_end = r.lease_end,
      approved_at = now(), approved_by = auth.uid()
    where id = v_id;
  end if;

  if p_req.proposed ? 'base_rate' then
    insert into public.property_rates (property_id, base_rate) values (v_id, (p_req.proposed->>'base_rate')::numeric)
    on conflict (property_id) do update set base_rate = excluded.base_rate, updated_at = now();
  end if;

  perform app.sync_faces(v_id);
  return v_id;
end $$;

-- Submit a new property (p_property null) or a core edit. Super Admin submissions apply at once
-- (still logged); everyone else's wait in the approval queue with the old values live.
create function public.submit_property_change(p_property uuid, p_changes jsonb, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_keys text[];
  v_bad text[];
  v_req public.property_change_requests%rowtype;
  v_snapshot jsonb;
  v_label text;
  v_id uuid;
begin
  perform app.require_perm('property.submit_change');
  select array_agg(k) into v_keys from jsonb_object_keys(p_changes) k;
  if v_keys is null then
    raise exception 'No changes submitted' using errcode = '22023';
  end if;
  select array_agg(k) into v_bad from unnest(v_keys) k where not (k = any(app.core_property_fields()));
  if v_bad is not null then
    raise exception 'Not an approval-controlled field: %', array_to_string(v_bad, ', ') using errcode = '22023';
  end if;

  -- Type-check now (bad dates/numbers fail at submission, not at approval).
  perform jsonb_populate_record(null::public.properties, p_changes - 'base_rate');
  if p_changes ? 'base_rate' and (p_changes->>'base_rate') is not null and (p_changes->>'base_rate')::numeric < 0 then
    raise exception 'Base rate cannot be negative' using errcode = '22023';
  end if;

  if p_property is null then
    if not (p_changes ?& array['district_id','place','holding_type','side_type']) then
      raise exception 'A new property needs district, place, holding type and side type' using errcode = '22023';
    end if;
    v_label := 'New: ' || (p_changes->>'place');
  else
    select code into v_label from public.properties where id = p_property;
    if v_label is null then
      raise exception 'Property not found' using errcode = 'P0002';
    end if;
    v_snapshot := app.property_snapshot(p_property, v_keys);
    -- Drop keys whose proposed value equals the live value.
    select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into p_changes
      from jsonb_each(p_changes) e
     where (v_snapshot->e.key) is distinct from e.value
       and not (e.key = 'base_rate' and (v_snapshot->>'base_rate')::numeric is not distinct from (e.value#>>'{}')::numeric);
    if p_changes = '{}'::jsonb then
      raise exception 'Nothing changed' using errcode = '22023';
    end if;
    select coalesce(jsonb_object_agg(k, v_snapshot->k), '{}'::jsonb) into v_snapshot
      from jsonb_object_keys(p_changes) k;
  end if;

  insert into public.property_change_requests (kind, property_id, proposed, base_snapshot, note, submitted_by)
  values (case when p_property is null then 'create' else 'update' end, p_property, p_changes, v_snapshot, p_note, auth.uid())
  returning * into v_req;

  perform app.log('property.change_submitted', 'change_request', v_req.id, v_label, p_property,
                  case when p_property is null then 'New property submitted for approval' else 'Core edit submitted for approval' end,
                  v_snapshot, p_changes, 'pending');

  if app.has_perm('approvals.decide') then
    v_id := app.apply_property_change(v_req);
    update public.property_change_requests
       set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = 'Applied directly by Super Admin',
           property_id = v_id
     where id = v_req.id;
    select code into v_label from public.properties where id = v_id;
    perform app.log(case when p_property is null then 'property.created' else 'property.updated' end,
                    'property', v_id, v_label, v_id, 'Applied directly by Super Admin', v_snapshot, p_changes, 'approved');
    return jsonb_build_object('request_id', v_req.id, 'status', 'approved', 'property_id', v_id);
  end if;

  return jsonb_build_object('request_id', v_req.id, 'status', 'pending', 'property_id', p_property);
end $$;

create function public.decide_change_request(p_request uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req public.property_change_requests%rowtype;
  v_now jsonb;
  v_id uuid;
  v_label text;
begin
  perform app.require_perm('approvals.decide');
  if p_decision not in ('approve','reject','return') then
    raise exception 'Decision must be approve, reject or return' using errcode = '22023';
  end if;
  select * into v_req from public.property_change_requests where id = p_request for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Request is already %', v_req.status using errcode = '22023';
  end if;
  if v_req.submitted_by = auth.uid() then
    raise exception 'You cannot decide your own request' using errcode = '42501';
  end if;
  if p_decision in ('reject','return') and coalesce(trim(p_note), '') = '' then
    raise exception 'Give a reason when rejecting or sending back' using errcode = '22023';
  end if;

  v_label := coalesce((select code from public.properties where id = v_req.property_id), 'New: ' || (v_req.proposed->>'place'));

  if p_decision = 'approve' then
    if v_req.kind = 'update' then
      v_now := app.property_snapshot(v_req.property_id, array(select jsonb_object_keys(v_req.proposed)));
      if v_now is distinct from v_req.base_snapshot then
        raise exception 'The property changed after this request was submitted. Send it back for resubmission.'
          using errcode = '40001';
      end if;
    end if;
    v_id := app.apply_property_change(v_req);
    v_label := (select code from public.properties where id = v_id);
  end if;

  update public.property_change_requests
     set status = case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'returned' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = p_note,
         property_id = coalesce(v_id, property_id)
   where id = p_request;

  perform app.log('property.change_' || case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'returned' end,
                  'change_request', p_request, v_label, coalesce(v_id, v_req.property_id), p_note,
                  v_req.base_snapshot, v_req.proposed,
                  case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'returned' end);
  return jsonb_build_object('status', p_decision, 'property_id', coalesce(v_id, v_req.property_id));
end $$;

create function public.withdraw_change_request(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.property_change_requests set status = 'withdrawn', decided_at = now()
   where id = p_request and status = 'pending' and submitted_by = auth.uid();
  if not found then
    raise exception 'Only your own pending requests can be withdrawn' using errcode = '42501';
  end if;
  perform app.log('property.change_withdrawn', 'change_request', p_request, null, null, null, null, null, 'withdrawn');
end $$;

-- Routine edits that do not need approval.
create function public.update_property_routine(p_property uuid, p_remarks text, p_landmark text, p_location_desc text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
  v_code text;
begin
  perform app.require_perm('property.routine_edit');
  select code, jsonb_build_object('remarks', remarks, 'landmark', landmark, 'location_desc', location_desc)
    into v_code, v_before from public.properties where id = p_property for update;
  if v_code is null then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;
  update public.properties set remarks = p_remarks, landmark = p_landmark, location_desc = p_location_desc where id = p_property;
  perform app.log('property.routine_edit', 'property', p_property, v_code, p_property, 'Routine details updated',
                  v_before, jsonb_build_object('remarks', p_remarks, 'landmark', p_landmark, 'location_desc', p_location_desc));
end $$;

create function public.set_property_op_status(p_property uuid, p_status text, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old text;
  v_code text;
begin
  perform app.require_perm('property.op_status');
  select op_status, code into v_old, v_code from public.properties where id = p_property for update;
  if v_code is null then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;
  update public.properties set op_status = p_status where id = p_property;
  perform app.log('property.op_status', 'property', p_property, v_code, p_property, p_note,
                  jsonb_build_object('op_status', v_old), jsonb_build_object('op_status', p_status));
end $$;

create function public.add_property_photo(p_property uuid, p_path text, p_caption text default null, p_taken_on date default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_code text;
begin
  perform app.require_perm('property.routine_edit');
  select code into v_code from public.properties where id = p_property;
  if v_code is null then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;
  if p_path !~ ('^' || p_property::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Photo path must be <property_id>/<file>' using errcode = '22023';
  end if;
  insert into public.property_photos (property_id, storage_path, caption, taken_on, uploaded_by)
  values (p_property, p_path, p_caption, coalesce(p_taken_on, current_date), auth.uid()) returning id into v_id;
  perform app.log('property.photo_added', 'property', p_property, v_code, p_property, coalesce(p_caption, 'Photo added'),
                  null, jsonb_build_object('path', p_path));
  return v_id;
end $$;

create function public.set_property_financials(p_property uuid, p_rent_paid_out numeric, p_rent_cycle text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
  v_code text;
begin
  perform app.require_perm('money.view');
  select code into v_code from public.properties where id = p_property;
  select to_jsonb(f) - 'property_id' - 'updated_at' into v_before from public.property_financials f where property_id = p_property;
  insert into public.property_financials (property_id, rent_paid_out, rent_cycle) values (p_property, p_rent_paid_out, p_rent_cycle)
  on conflict (property_id) do update set rent_paid_out = excluded.rent_paid_out, rent_cycle = excluded.rent_cycle, updated_at = now();
  perform app.log('property.rent_changed', 'property', p_property, v_code, p_property, 'Rent paid out updated', null, null, null,
                  v_before, jsonb_build_object('rent_paid_out', p_rent_paid_out, 'rent_cycle', p_rent_cycle));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------------------------
create function public.check_booking(p_face uuid, p_start date, p_end date, p_units int default 1, p_exclude uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_face public.property_faces%rowtype;
  v_range daterange;
  v_peak int;
  v_conflicts jsonb;
  v_dispute boolean;
  v_op text;
  v_flex jsonb;
begin
  perform app.require_perm('booking.view');
  if p_start is null or p_end is null or p_start > p_end then
    return jsonb_build_object('ok', false, 'reason', 'invalid_dates', 'message', 'Start and end dates are required and start must be on or before end.');
  end if;
  select * into v_face from public.property_faces where id = p_face and active;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_face', 'message', 'That face does not exist or is inactive.');
  end if;
  v_range := daterange(p_start, p_end, '[]');
  select exists (select 1 from public.disputes where property_id = v_face.property_id and status = 'open'),
         (select op_status from public.properties where id = v_face.property_id)
    into v_dispute, v_op;
  if v_dispute then
    return jsonb_build_object('ok', false, 'reason', 'disputed', 'message', 'This property has an open dispute and cannot be booked until it is resolved.');
  end if;
  if v_op = 'construction' then
    return jsonb_build_object('ok', false, 'reason', 'construction', 'message', 'This property is under construction.');
  end if;
  if (select p.needs_reconciliation or v_face.needs_reconciliation from public.properties p where p.id = v_face.property_id) then
    return jsonb_build_object('ok', false, 'reason', 'needs_reconciliation',
      'message', 'The imported data for this property is inconsistent (see Data quality). The owner must reconcile it before new bookings.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'booking_no', b.booking_no, 'client', b.client_name_snapshot, 'start_date', b.start_date,
           'end_date', b.end_date, 'units', b.units, 'dates_pending', b.dates_pending) order by lower(b.period)), '[]'::jsonb)
    into v_conflicts
    from public.bookings b
   where b.face_id = p_face and b.status = 'confirmed' and b.period && v_range
     and (p_exclude is null or b.id <> p_exclude);

  select jsonb_agg(jsonb_build_object('booking_no', b.booking_no, 'client', b.client_name_snapshot, 'end_date', b.end_date))
    into v_flex
    from public.bookings b
   where b.face_id = p_face and b.status = 'confirmed' and b.end_date < current_date and b.flex_removed_at is null;

  v_peak := app.face_peak_units(p_face, v_range, p_exclude);
  if v_peak + p_units > v_face.capacity_units then
    return jsonb_build_object(
      'ok', false, 'reason', 'overlap',
      'message', case when v_face.capacity_units = 1
                      then 'This face is already booked for part of that period.'
                      else format('Only %s of %s units are free for that period.', greatest(v_face.capacity_units - v_peak, 0), v_face.capacity_units) end,
      'conflicts', v_conflicts,
      'earliest_start', app.face_earliest_start(p_face, p_start, (p_end - p_start) + 1, p_units, p_exclude),
      'capacity_units', v_face.capacity_units, 'peak_units', v_peak);
  end if;

  return jsonb_build_object('ok', true, 'capacity_units', v_face.capacity_units, 'peak_units', v_peak,
                            'maintenance', v_op = 'maintenance', 'flex_pending', v_flex);
end $$;

create function public.create_booking(
  p_client uuid, p_property uuid, p_face uuid, p_start date, p_end date,
  p_units int default 1, p_monthly_rate numeric default null, p_total_amount numeric default null,
  p_po_number text default null, p_notes text default null, p_agency_name text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_check jsonb;
  v_client public.clients%rowtype;
  v_face public.property_faces%rowtype;
  v_code text;
  v_id uuid;
  v_no text;
begin
  perform app.require_perm('booking.create');
  select * into v_client from public.clients where id = p_client and active;
  if not found then
    raise exception 'Client not found or inactive' using errcode = 'P0002';
  end if;
  -- Lock the face first so the check and the insert see the same world.
  select * into v_face from public.property_faces where id = p_face and property_id = p_property for update;
  if not found then
    raise exception 'That face does not belong to the property' using errcode = '22023';
  end if;
  v_check := public.check_booking(p_face, p_start, p_end, coalesce(p_units, 1));
  if not (v_check->>'ok')::boolean then
    perform app.log('booking.blocked', 'booking', null, null, p_property, v_check->>'message',
                    null, jsonb_build_object('client', v_client.name, 'face', v_face.label, 'start_date', p_start, 'end_date', p_end),
                    'blocked');
    return v_check;
  end if;

  insert into public.bookings (property_id, face_id, client_id, client_name_snapshot, units, start_date, end_date,
                               status, po_number, notes, agency_name, origin, created_by)
  values (p_property, p_face, p_client, v_client.name, coalesce(p_units, 1), p_start, p_end,
          'confirmed', nullif(trim(p_po_number), ''), p_notes, nullif(trim(p_agency_name), ''), 'app', auth.uid())
  returning id, booking_no into v_id, v_no;

  if p_monthly_rate is not null or p_total_amount is not null then
    insert into public.booking_financials (booking_id, monthly_rate, total_amount) values (v_id, p_monthly_rate, p_total_amount);
  end if;

  select code into v_code from public.properties where id = p_property;
  perform app.log('booking.created', 'booking', v_id, v_no, p_property,
                  format('%s booked %s face %s, %s to %s', v_client.name, v_code, v_face.label, p_start, p_end),
                  null, jsonb_build_object('client', v_client.name, 'face', v_face.label, 'units', coalesce(p_units, 1),
                                           'start_date', p_start, 'end_date', p_end, 'po_number', p_po_number),
                  null, null, jsonb_build_object('monthly_rate', p_monthly_rate, 'total_amount', p_total_amount));
  return jsonb_build_object('ok', true, 'booking_id', v_id, 'booking_no', v_no, 'warnings', v_check - 'ok');
end $$;

-- Fill in or correct dates (the imported bookings arrive without any).
create function public.set_booking_dates(p_booking uuid, p_start date, p_end date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings%rowtype;
  v_check jsonb;
begin
  perform app.require_perm('booking.create');
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.status <> 'confirmed' then
    raise exception 'Only confirmed bookings can be re-dated' using errcode = '22023';
  end if;
  perform 1 from public.property_faces where id = b.face_id for update;
  v_check := public.check_booking(b.face_id, p_start, p_end, b.units, b.id);
  if not (v_check->>'ok')::boolean and v_check->>'reason' <> 'disputed' then
    return v_check;
  end if;
  update public.bookings set start_date = p_start, end_date = p_end where id = p_booking;
  perform app.log('booking.dates_set', 'booking', p_booking, b.booking_no, b.property_id, 'Booking dates set',
                  jsonb_build_object('start_date', b.start_date, 'end_date', b.end_date),
                  jsonb_build_object('start_date', p_start, 'end_date', p_end));
  return jsonb_build_object('ok', true);
end $$;

-- Sales records the amount but cannot read it back; only money.view can.
create function public.set_booking_amount(p_booking uuid, p_monthly_rate numeric, p_total_amount numeric default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_no text;
  v_prop uuid;
  v_before jsonb;
begin
  perform app.require_perm('booking.create');
  select booking_no, property_id into v_no, v_prop from public.bookings where id = p_booking;
  if v_no is null then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  select to_jsonb(f) - 'booking_id' - 'updated_at' into v_before from public.booking_financials f where booking_id = p_booking;
  insert into public.booking_financials (booking_id, monthly_rate, total_amount) values (p_booking, p_monthly_rate, p_total_amount)
  on conflict (booking_id) do update set monthly_rate = excluded.monthly_rate, total_amount = excluded.total_amount, updated_at = now();
  perform app.log('booking.amount_set', 'booking', p_booking, v_no, v_prop, 'Booking amount recorded', null, null, null,
                  v_before, jsonb_build_object('monthly_rate', p_monthly_rate, 'total_amount', p_total_amount));
end $$;

create function public.cancel_booking(p_booking uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings%rowtype;
begin
  perform app.require_perm('booking.cancel');
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A cancellation reason is required' using errcode = '22023';
  end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.status = 'cancelled' then
    raise exception 'Booking not found or already cancelled' using errcode = '22023';
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = p_reason
   where id = p_booking;
  perform app.log('booking.cancelled', 'booking', p_booking, b.booking_no, b.property_id, p_reason,
                  jsonb_build_object('status', b.status), jsonb_build_object('status', 'cancelled'));
end $$;

create function public.mark_flex_removed(p_booking uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings%rowtype;
begin
  perform app.require_perm('booking.flex_mark');
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.status <> 'confirmed' then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  if b.end_date is null or b.end_date >= current_date then
    raise exception 'The booking has not ended yet' using errcode = '22023';
  end if;
  if b.flex_removed_at is not null then
    raise exception 'Flex already marked removed' using errcode = '22023';
  end if;
  update public.bookings set flex_removed_at = now(), flex_removed_by = auth.uid(), flex_note = p_note where id = p_booking;
  perform app.log('booking.flex_removed', 'booking', p_booking, b.booking_no, b.property_id, coalesce(p_note, 'Flex removed'),
                  jsonb_build_object('flex', 'up'), jsonb_build_object('flex', 'removed'));
end $$;

create function public.add_booking_attachment(p_booking uuid, p_path text, p_file_name text, p_mime text, p_size int)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_no text;
  v_prop uuid;
begin
  perform app.require_perm('booking.create');
  select booking_no, property_id into v_no, v_prop from public.bookings where id = p_booking;
  if v_no is null then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  if p_path !~ ('^' || p_booking::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Attachment path must be <booking_id>/<file>' using errcode = '22023';
  end if;
  insert into public.booking_attachments (booking_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  values (p_booking, p_path, p_file_name, p_mime, p_size, auth.uid()) returning id into v_id;
  perform app.log('booking.po_uploaded', 'booking', p_booking, v_no, v_prop, p_file_name);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------------------------------
create function public.save_client(p_client uuid, p_fields jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.clients%rowtype;
  v_before jsonb;
  v_allowed text[] := array['name','segment_id','is_agency','contact_person','phone','email','billing_address','gstin','pan','remarks','active'];
  v_bad text[];
begin
  perform app.require_perm('client.edit');
  select array_agg(k) into v_bad from jsonb_object_keys(p_fields) k where not (k = any(v_allowed));
  if v_bad is not null then
    raise exception 'Unknown client field: %', array_to_string(v_bad, ', ') using errcode = '22023';
  end if;
  if p_fields ? 'name' and coalesce(trim(p_fields->>'name'), '') = '' then
    raise exception 'Client name is required' using errcode = '22023';
  end if;

  if p_client is null then
    r := jsonb_populate_record(null::public.clients, p_fields);
    insert into public.clients (code, name, segment_id, is_agency, contact_person, phone, email, billing_address, gstin, pan, remarks, created_by)
    values ('CL-' || lpad(nextval('public.client_code_seq')::text, 4, '0'),
            trim(r.name), r.segment_id, coalesce(r.is_agency, false), r.contact_person, r.phone, lower(r.email),
            r.billing_address, upper(r.gstin), upper(r.pan), r.remarks, auth.uid())
    returning * into r;
    perform app.log('client.created', 'client', r.id, r.name, null, null, null, to_jsonb(r) - 'source');
  else
    select * into r from public.clients where id = p_client for update;
    if not found then
      raise exception 'Client not found' using errcode = 'P0002';
    end if;
    v_before := to_jsonb(r) - 'source';
    r := jsonb_populate_record(r, p_fields);
    update public.clients set name = trim(r.name), segment_id = r.segment_id, is_agency = r.is_agency,
      contact_person = r.contact_person, phone = r.phone, email = lower(r.email), billing_address = r.billing_address,
      gstin = upper(r.gstin), pan = upper(r.pan), remarks = r.remarks, active = r.active
    where id = p_client returning * into r;
    perform app.log('client.updated', 'client', r.id, r.name, null, null, v_before, to_jsonb(r) - 'source');
  end if;
  return r.id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Landlords
-- ---------------------------------------------------------------------------------------------
create function public.save_landlord(p_landlord uuid, p_fields jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.landlords%rowtype;
  v_before jsonb;
  v_allowed text[] := array['name','phone','landlord_type','address','tax_name','tax_rate','notes'];
  v_bad text[];
begin
  perform app.require_perm('landlord.edit');
  select array_agg(k) into v_bad from jsonb_object_keys(p_fields) k where not (k = any(v_allowed));
  if v_bad is not null then
    raise exception 'Unknown landlord field: %', array_to_string(v_bad, ', ') using errcode = '22023';
  end if;
  if p_landlord is null then
    r := jsonb_populate_record(null::public.landlords, p_fields);
    if coalesce(trim(r.name), '') = '' then
      raise exception 'Landlord name is required' using errcode = '22023';
    end if;
    insert into public.landlords (code, name, phone, landlord_type, address, tax_name, tax_rate, notes, created_by)
    values ('LL-' || lpad(nextval('public.landlord_code_seq')::text, 4, '0'), trim(r.name), r.phone,
            coalesce(r.landlord_type, 'private'), r.address, r.tax_name, r.tax_rate, r.notes, auth.uid())
    returning * into r;
    perform app.log('landlord.created', 'landlord', r.id, r.name, null, null, null, to_jsonb(r) - 'source');
  else
    select * into r from public.landlords where id = p_landlord for update;
    if not found then
      raise exception 'Landlord not found' using errcode = 'P0002';
    end if;
    v_before := to_jsonb(r) - 'source';
    r := jsonb_populate_record(r, p_fields);
    update public.landlords set name = r.name, phone = r.phone, landlord_type = r.landlord_type, address = r.address,
      tax_name = r.tax_name, tax_rate = r.tax_rate, notes = r.notes
    where id = p_landlord returning * into r;
    perform app.log('landlord.updated', 'landlord', r.id, r.name, null, null, v_before, to_jsonb(r) - 'source');
  end if;
  return r.id;
end $$;

create function public.set_landlord_bank(p_landlord uuid, p_account_name text, p_account_number text, p_ifsc text, p_upi text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  perform app.require_perm('landlord.bank.view');
  select name into v_name from public.landlords where id = p_landlord;
  if v_name is null then
    raise exception 'Landlord not found' using errcode = 'P0002';
  end if;
  insert into public.landlord_bank_accounts (landlord_id, account_name, account_number, ifsc, upi, updated_by)
  values (p_landlord, p_account_name, p_account_number, upper(nullif(trim(p_ifsc), '')), p_upi, auth.uid())
  on conflict (landlord_id) do update set account_name = excluded.account_name, account_number = excluded.account_number,
    ifsc = excluded.ifsc, upi = excluded.upi, updated_at = now(), updated_by = auth.uid();
  -- The log records that bank details changed, never the numbers themselves.
  perform app.log('landlord.bank_changed', 'landlord', p_landlord, v_name, null, 'Bank details updated');
end $$;

-- ---------------------------------------------------------------------------------------------
-- Disputes
-- ---------------------------------------------------------------------------------------------
create function public.raise_dispute(p_property uuid, p_reason_code text, p_reason_text text,
                                     p_reported_on date default current_date, p_remarks text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_code text;
  v_no text;
begin
  perform app.require_perm('dispute.raise');
  select code into v_code from public.properties where id = p_property;
  if v_code is null then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.disputes where property_id = p_property and status = 'open') then
    raise exception '% already has an open dispute', v_code using errcode = '23505';
  end if;
  v_no := 'DSP-' || lpad(nextval('public.dispute_code_seq')::text, 4, '0');
  insert into public.disputes (code, property_id, reason_code, reason_text, reported_on, reported_by, remarks)
  values (v_no, p_property, p_reason_code, p_reason_text, coalesce(p_reported_on, current_date), auth.uid(), p_remarks)
  returning id into v_id;
  perform app.log('dispute.raised', 'dispute', v_id, v_no, p_property, coalesce(p_reason_text, p_reason_code),
                  null, jsonb_build_object('reason_code', p_reason_code, 'reason_text', p_reason_text));
  return v_id;
end $$;

create function public.resolve_dispute(p_dispute uuid, p_resolution text, p_resolved_on date default current_date)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.disputes%rowtype;
begin
  perform app.require_perm('dispute.resolve');
  if coalesce(trim(p_resolution), '') = '' then
    raise exception 'Describe how the dispute was resolved' using errcode = '22023';
  end if;
  select * into d from public.disputes where id = p_dispute for update;
  if not found or d.status <> 'open' then
    raise exception 'Dispute not found or already resolved' using errcode = '22023';
  end if;
  update public.disputes set status = 'resolved', resolution = p_resolution, resolved_on = coalesce(p_resolved_on, current_date),
         resolved_by = auth.uid() where id = p_dispute;
  perform app.log('dispute.resolved', 'dispute', p_dispute, d.code, d.property_id, p_resolution,
                  jsonb_build_object('status', 'open'), jsonb_build_object('status', 'resolved'));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Users (the auth user itself is created server-side with the service role; see app/settings)
-- ---------------------------------------------------------------------------------------------
create function public.save_profile(p_user uuid, p_full_name text, p_phone text, p_role text, p_active boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
begin
  perform app.require_perm('settings.manage');
  if p_user = auth.uid() and (p_role <> 'super_admin' or not p_active) then
    raise exception 'You cannot remove your own Super Admin access' using errcode = '42501';
  end if;
  select to_jsonb(p) into v_before from public.profiles p where user_id = p_user;
  insert into public.profiles (user_id, full_name, phone, role_key, active) values (p_user, p_full_name, p_phone, p_role, p_active)
  on conflict (user_id) do update set full_name = excluded.full_name, phone = excluded.phone,
    role_key = excluded.role_key, active = excluded.active;
  perform app.log('user.saved', 'user', p_user, p_full_name, null, null, v_before,
                  jsonb_build_object('full_name', p_full_name, 'phone', p_phone, 'role_key', p_role, 'active', p_active));
end $$;

create function public.save_client_segment(p_id smallint, p_name text, p_active boolean) returns smallint
language plpgsql security definer set search_path = '' as $$
declare
  v_id smallint;
begin
  perform app.require_perm('settings.manage');
  if p_id is null then
    insert into public.client_segments (name, active) values (trim(p_name), coalesce(p_active, true)) returning id into v_id;
  else
    update public.client_segments set name = trim(p_name), active = p_active where id = p_id returning id into v_id;
  end if;
  perform app.log('settings.segment_saved', 'settings', null, p_name);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Data reconciliation
-- ---------------------------------------------------------------------------------------------
create function public.clear_reconciliation(p_property uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
begin
  perform app.require_perm('import.run');
  if coalesce(trim(p_note), '') = '' then
    raise exception 'Record what was reconciled' using errcode = '22023';
  end if;
  update public.properties set needs_reconciliation = false where id = p_property returning code into v_code;
  if v_code is null then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;
  update public.property_faces set needs_reconciliation = false, reconciliation_note = p_note where property_id = p_property;
  perform app.log('property.reconciled', 'property', p_property, v_code, p_property, p_note,
                  jsonb_build_object('needs_reconciliation', true), jsonb_build_object('needs_reconciliation', false));
end $$;

create function public.resolve_import_issue(p_issue bigint, p_resolution text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('import.run');
  if p_resolution not in ('resolved','accepted') then
    raise exception 'Resolution must be resolved or accepted' using errcode = '22023';
  end if;
  update public.import_issues set resolution = p_resolution, resolution_note = p_note, resolved_by = auth.uid(), resolved_at = now()
   where id = p_issue;
  perform app.log('import.issue_' || p_resolution, 'import', null, p_issue::text, null, p_note);
end $$;

-- Exports leave a trace too (who sent which vacancy list out of the building).
create function public.log_export(p_kind text, p_count int, p_filters jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('vacancy.export');
  perform app.log('export.' || p_kind, 'export', null, p_kind, null, format('%s properties exported', p_count), null, p_filters);
end $$;
