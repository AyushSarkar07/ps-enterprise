-- PS Drishti · 0300 · Bookings, double-booking prevention, availability.
--
-- Booking model
--   client + property + face + [start_date, end_date] (+ units for pooled inventory).
--   Stored status is draft | confirmed | cancelled. "Active" and "Ended" are derived from dates,
--   so a booking can never be left "active" after its end date by someone forgetting to update it.
--   Imported bookings with no dates are allowed (the source has none) but occupy the face with an
--   unbounded period until someone fills the dates in. That is deliberately conservative: an
--   undated booking blocks the board rather than letting it be sold twice.
--
-- Double-booking prevention, in three layers
--   1. Exclusive faces (capacity 1): an EXCLUDE constraint on (face_id, period). The database
--      itself refuses an overlap, whatever the write path.
--   2. Pooled faces (capacity N units): a BEFORE trigger locks the face row and checks that the
--      peak concurrent units over the new period stay within capacity. The lock serialises two
--      sales users booking the same pool at the same moment.
--   3. The create_booking RPC runs the same check first to return a readable explanation, the
--      conflicting bookings and the earliest free start date.

create sequence public.booking_no_seq;

create table public.bookings (
  id                    uuid primary key default gen_random_uuid(),
  booking_no            text not null unique default ('BK-' || lpad(nextval('public.booking_no_seq')::text, 5, '0')),
  property_id           uuid not null references public.properties(id),
  face_id               uuid not null references public.property_faces(id),
  client_id             uuid not null references public.clients(id),
  client_name_snapshot  text not null,          -- the client's name when booked, kept if renamed later
  units                 int not null default 1 check (units >= 1),
  start_date            date,
  end_date              date,
  period                daterange generated always as
                          (daterange(coalesce(start_date, '-infinity'::date), coalesce(end_date, 'infinity'::date), '[]')) stored,
  dates_pending         boolean generated always as (start_date is null or end_date is null) stored,
  status                text not null default 'confirmed' check (status in ('draft','confirmed','cancelled')),
  exclusive             boolean not null default true,   -- maintained by trigger from face capacity
  po_number             text,
  agency_name           text,                   -- e.g. booked via Sumit Ji (Anandam Agencies)
  notes                 text,
  flex_removed_at       timestamptz,
  flex_removed_by       uuid,
  flex_note             text,
  cancelled_at          timestamptz,
  cancelled_by          uuid,
  cancel_reason         text,
  origin                text not null default 'app' check (origin in ('app','import')),
  source                jsonb,
  created_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint date_order check (start_date is null or end_date is null or start_date <= end_date),
  constraint app_bookings_dated check (origin = 'import' or status = 'draft' or (start_date is not null and end_date is not null)),
  constraint cancel_complete check (status <> 'cancelled' or cancelled_at is not null),
  constraint no_overlap_on_exclusive_face
    exclude using gist (face_id with =, period with &&) where (status = 'confirmed' and exclusive)
);
create index bookings_property_idx on public.bookings (property_id);
create index bookings_client_idx on public.bookings (client_id);
create index bookings_face_period_idx on public.bookings using gist (face_id, period) where status = 'confirmed';
create index bookings_end_idx on public.bookings (end_date) where status = 'confirmed';
create trigger bookings_touch before update on public.bookings for each row execute function app.touch_updated_at();

-- Admin-only money for a booking.
create table public.booking_financials (
  booking_id    uuid primary key references public.bookings(id) on delete cascade,
  monthly_rate  numeric(12,2) check (monthly_rate >= 0),
  total_amount  numeric(14,2) check (total_amount >= 0),
  updated_at    timestamptz not null default now()
);

create table public.booking_attachments (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid not null references public.bookings(id) on delete cascade,
  kind          text not null default 'purchase_order' check (kind in ('purchase_order','other')),
  storage_path  text not null unique,
  file_name     text not null,
  mime_type     text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  size_bytes    int not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by   uuid,
  uploaded_at   timestamptz not null default now()
);
create index booking_attachments_booking_idx on public.booking_attachments (booking_id);

-- ---------------------------------------------------------------------------------------------
-- Capacity check shared by the trigger and the RPC.
-- Peak concurrent units on a face over a range, ignoring one booking (for edits).
-- The peak of a set of intervals is reached at the start of one of them, so checking the range
-- start plus every overlapping booking's start is exact.
-- ---------------------------------------------------------------------------------------------
create function app.face_peak_units(p_face uuid, p_range daterange, p_exclude uuid default null)
returns int
language sql stable security definer set search_path = '' as $$
  with o as (
    select b.period, b.units from public.bookings b
    where b.face_id = p_face and b.status = 'confirmed' and b.period && p_range
      and (p_exclude is null or b.id <> p_exclude)
  ), pts as (
    select lower(p_range) as d
    union
    select lower(o.period) from o where lower(o.period) > lower(p_range)
  )
  select coalesce(max(s.u), 0)::int from (
    select (select coalesce(sum(o.units), 0) from o where o.period @> pts.d) as u from pts
  ) s
$$;

create function app.bookings_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_face public.property_faces%rowtype;
  v_peak int;
begin
  select * into v_face from public.property_faces where id = new.face_id for update;
  if not found then
    raise exception 'Face % does not exist', new.face_id;
  end if;
  if v_face.property_id <> new.property_id then
    raise exception 'Face % does not belong to property %', new.face_id, new.property_id using errcode = '23514';
  end if;
  new.exclusive := v_face.capacity_units = 1;
  if new.exclusive and new.units <> 1 then
    raise exception 'A single face is booked whole; units must be 1' using errcode = '23514';
  end if;
  if new.units > v_face.capacity_units then
    raise exception 'Booking takes % units but the face has %', new.units, v_face.capacity_units using errcode = '23514';
  end if;
  if new.status = 'confirmed' and not new.exclusive then
    v_peak := app.face_peak_units(new.face_id, new.period, case when tg_op = 'UPDATE' then new.id end);
    if v_peak + new.units > v_face.capacity_units then
      raise exception 'Pool over-allocated: % units already booked of %, % requested', v_peak, v_face.capacity_units, new.units
        using errcode = '23P01';
    end if;
  end if;
  return new;
end $$;

create trigger bookings_guard before insert or update of face_id, property_id, units, start_date, end_date, status
  on public.bookings for each row execute function app.bookings_guard();

-- First date on or after p_from when the face has at least p_units free for p_days days.
-- Returns null when an undated (open-ended) booking blocks the face indefinitely.
create function app.face_earliest_start(p_face uuid, p_from date, p_days int, p_units int default 1, p_exclude uuid default null)
returns date
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cap int;
  v_d date := p_from;
  v_next date;
  v_open boolean;
  i int := 0;
begin
  select capacity_units into v_cap from public.property_faces where id = p_face;
  loop
    i := i + 1;
    exit when i > 500;
    if app.face_peak_units(p_face, daterange(v_d, v_d + greatest(p_days, 1) - 1, '[]'), p_exclude) + p_units <= v_cap then
      return v_d;
    end if;
    select min(b.end_date), bool_or(b.end_date is null)
      into v_next, v_open
      from public.bookings b
     where b.face_id = p_face and b.status = 'confirmed'
       and b.period && daterange(v_d, v_d + greatest(p_days, 1) - 1, '[]')
       and (p_exclude is null or b.id <> p_exclude);
    if v_next is null then
      return null;   -- only open-ended bookings remain in the way
    end if;
    v_d := v_next + 1;
  end loop;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Availability
-- ---------------------------------------------------------------------------------------------
-- Per-face state on a date. SECURITY INVOKER: callers only see faces/bookings RLS lets them see.
create function public.face_state(p_as_of date default current_date)
returns table (
  face_id uuid, property_id uuid, label text, capacity_units int,
  used_units int, flex_pending_units int, free_units int,
  dates_pending boolean, free_from date, needs_reconciliation boolean
)
language sql stable set search_path = '' as $$
  select f.id, f.property_id, f.label, f.capacity_units,
         coalesce(cur.used, 0)::int,
         coalesce(fx.units, 0)::int,
         greatest(f.capacity_units - coalesce(cur.used, 0) - coalesce(fx.units, 0), 0)::int,
         coalesce(cur.undated, false),
         app.face_earliest_start(f.id, p_as_of, 1, 1),
         f.needs_reconciliation
  from public.property_faces f
  left join lateral (
    select sum(b.units) as used, bool_or(b.dates_pending) as undated
    from public.bookings b
    where b.face_id = f.id and b.status = 'confirmed' and b.period @> p_as_of
  ) cur on true
  left join lateral (
    -- ended bookings whose flex is still up keep the face occupied today
    select sum(b.units) as units
    from public.bookings b
    where b.face_id = f.id and b.status = 'confirmed'
      and b.end_date < p_as_of and b.flex_removed_at is null
  ) fx on true
  where f.active
$$;

-- Per-property state. This is the single definition of "status" that every screen uses.
-- Precedence: disputed > construction > maintenance > booked > partly_booked > available.
-- flex_pending is a separate flag so "booking ended, flag not removed" is never hidden.
create function public.property_state(p_as_of date default current_date)
returns table (
  property_id uuid, status text, flex_pending boolean, dates_pending boolean,
  faces_total int, faces_free int, units_total int, units_free int,
  booked_until date, free_from date, current_client_ids uuid[], current_clients text[],
  open_dispute_id uuid, needs_reconciliation boolean
)
language sql stable set search_path = '' as $$
  with fs as (select * from public.face_state(p_as_of)),
  agg as (
    select fs.property_id,
           count(*)::int as faces_total,
           count(*) filter (where fs.free_units > 0)::int as faces_free,
           sum(fs.capacity_units)::int as units_total,
           sum(fs.free_units)::int as units_free,
           bool_or(fs.flex_pending_units > 0) as flex_pending,
           bool_or(fs.dates_pending) as dates_pending,
           sum(fs.used_units)::int as used_units,
           min(fs.free_from) as free_from,
           bool_or(fs.needs_reconciliation) as face_recon
    from fs group by fs.property_id
  ),
  cur as (
    select b.property_id,
           max(b.end_date) as booked_until,
           array_agg(distinct b.client_id) as client_ids,
           array_agg(distinct b.client_name_snapshot) as client_names
    from public.bookings b
    where b.status = 'confirmed' and b.period @> p_as_of
    group by b.property_id
  )
  select p.id,
         case
           when d.id is not null then 'disputed'
           when p.op_status = 'construction' then 'construction'
           when p.op_status = 'maintenance' then 'maintenance'
           when coalesce(a.units_free, 0) = 0 then 'booked'
           when coalesce(a.used_units, 0) > 0 or a.flex_pending then 'partly_booked'
           else 'available'
         end,
         coalesce(a.flex_pending, false),
         coalesce(a.dates_pending, false),
         coalesce(a.faces_total, 0), coalesce(a.faces_free, 0),
         coalesce(a.units_total, 0), coalesce(a.units_free, 0),
         c.booked_until, a.free_from, c.client_ids, c.client_names,
         d.id,
         p.needs_reconciliation or coalesce(a.face_recon, false)
  from public.properties p
  left join agg a on a.property_id = p.id
  left join cur c on c.property_id = p.id
  left join public.disputes d on d.property_id = p.id and d.status = 'open'
$$;

-- Convenience view for list screens (today). security_invoker keeps RLS of the caller.
create view public.property_overview with (security_invoker = on) as
  select p.id, p.code, p.district_id, dt.name as district, p.city, p.place, p.landmark,
         p.holding_type, ht.label as holding_type_label, p.width_ft, p.height_ft, p.area_sqft, p.size_note,
         p.side_type, p.faces_count, p.quantity, p.lighting, p.op_status,
         p.latitude, p.longitude, p.landlord_id, p.lease_start, p.lease_end,
         s.status, s.flex_pending, s.dates_pending, s.faces_total, s.faces_free,
         s.units_total, s.units_free, s.booked_until, s.free_from,
         s.current_client_ids, s.current_clients, s.open_dispute_id, s.needs_reconciliation,
         lower(p.code || ' ' || p.place || ' ' || coalesce(p.landmark, '') || ' ' || coalesce(array_to_string(s.current_clients, ' '), '')) as search_text,
         p.created_at, p.updated_at
  from public.properties p
  join public.districts dt on dt.id = p.district_id
  join public.holding_types ht on ht.key = p.holding_type
  join public.property_state(current_date) s on s.property_id = p.id;

-- Everything the dashboard needs in one round trip, computed from live records (never stored).
-- SECURITY INVOKER, so each count only covers rows the caller may see.
create function public.estate_summary(p_as_of date default current_date) returns jsonb
language sql stable set search_path = '' as $$
  with s as (select * from public.property_state(p_as_of)),
  p as (select * from public.properties)
  select jsonb_build_object(
    'total', (select count(*) from s),
    'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from s group by status) x),
    'flex_pending', (select count(*) from s where flex_pending),
    'dates_pending_properties', (select count(*) from s where dates_pending),
    'needs_reconciliation', (select count(*) from s where needs_reconciliation),
    'free_now', (select count(*) from s where status in ('available','partly_booked')),
    'free_30', (select count(*) from s where status not in ('disputed','construction') and free_from <= p_as_of + 30),
    'free_60', (select count(*) from s where status not in ('disputed','construction') and free_from <= p_as_of + 60),
    'ending_30', (select count(*) from public.bookings b where b.status = 'confirmed' and b.end_date between p_as_of and p_as_of + 30),
    'no_gps', (select count(*) from p where latitude is null),
    'no_lease', (select count(*) from p where lease_start is null or lease_end is null),
    'no_landlord', (select count(*) from p where landlord_id is null),
    'no_base_rate', (select count(*) from p where not exists (select 1 from public.property_rates r where r.property_id = p.id and r.base_rate is not null)),
    'no_photo', (select count(*) from p where not exists (select 1 from public.property_photos ph where ph.property_id = p.id)),
    'pending_approvals', (select count(*) from public.property_change_requests where status = 'pending'),
    'open_disputes', (select count(*) from public.disputes where status = 'open'),
    'long_disputes', (select count(*) from public.disputes where status = 'open' and reported_on < p_as_of - 30),
    'by_district', (
      select coalesce(jsonb_agg(jsonb_build_object('district', d.name, 'total', x.total, 'booked', x.booked, 'free', x.free, 'disputed', x.disputed) order by d.sort_order), '[]'::jsonb)
      from public.districts d
      join (
        select p.district_id, count(*) total,
               count(*) filter (where s.status in ('booked','partly_booked')) booked,
               count(*) filter (where s.status in ('available','partly_booked')) free,
               count(*) filter (where s.status = 'disputed') disputed
        from p join s on s.property_id = p.id group by p.district_id
      ) x on x.district_id = d.id
    )
  )
$$;

-- Per-client rollup over a period (Client master and Client 360). No money: see client_value().
create function public.client_summary(p_from date, p_to date)
returns table (client_id uuid, bookings int, active_now int, properties_now int, properties_in_period int,
               avg_days numeric, undated int)
language sql stable set search_path = '' as $$
  select b.client_id,
         count(*) filter (where b.period && daterange(p_from, p_to, '[]'))::int,
         count(*) filter (where b.period @> current_date)::int,
         count(distinct b.property_id) filter (where b.period @> current_date)::int,
         count(distinct b.property_id) filter (where b.period && daterange(p_from, p_to, '[]'))::int,
         round(avg(b.end_date - b.start_date + 1) filter (where not b.dates_pending and b.period && daterange(p_from, p_to, '[]')), 0),
         count(*) filter (where b.dates_pending)::int
  from public.bookings b
  where b.status = 'confirmed'
  group by b.client_id
$$;

-- Booking value per client over a period: monthly rate pro-rated to the days inside the period.
-- Undated bookings are excluded (their period is unknown) and counted separately by the caller.
create function public.client_value(p_from date, p_to date)
returns table (client_id uuid, value numeric, priced_bookings int, unpriced_bookings int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_perm('money.view');
  return query
  select b.client_id,
         round(sum(f.monthly_rate * (upper(r.o) - lower(r.o)) / (365.25 / 12.0)) filter (where f.monthly_rate is not null), 0),
         count(*) filter (where f.monthly_rate is not null)::int,
         count(*) filter (where f.monthly_rate is null)::int
  from public.bookings b
  left join public.booking_financials f on f.booking_id = b.id
  cross join lateral (select b.period * daterange(p_from, p_to, '[]') as o) r
  where b.status = 'confirmed' and not b.dates_pending and not isempty(r.o)
  group by b.client_id;
end $$;

-- Bookings with derived lifecycle state, for lists. No money here.
create view public.booking_overview with (security_invoker = on) as
  select b.id, b.booking_no, b.property_id, p.code as property_code, p.place, dt.name as district,
         b.face_id, f.label as face_label, f.capacity_units, b.units,
         b.client_id, b.client_name_snapshot as client_name,
         b.start_date, b.end_date, b.dates_pending, b.status, b.po_number, b.agency_name, b.notes,
         b.flex_removed_at, b.origin, b.created_at,
         case
           when b.status <> 'confirmed' then b.status
           when b.dates_pending then 'dates_pending'
           when b.start_date > current_date then 'upcoming'
           when b.end_date >= current_date then 'active'
           when b.flex_removed_at is null then 'ended_flex_up'
           else 'ended'
         end as lifecycle,
         (b.status = 'confirmed' and b.end_date between current_date and current_date + 30) as ending_30d,
         exists (select 1 from public.booking_attachments a where a.booking_id = b.id) as has_po_file
  from public.bookings b
  join public.properties p on p.id = b.property_id
  join public.districts dt on dt.id = p.district_id
  join public.property_faces f on f.id = b.face_id;
